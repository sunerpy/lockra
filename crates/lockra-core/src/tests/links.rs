//! The link suggestions: what the webview is offered, how the chosen pairs are linked in one
//! write, and how this device keeps the ones the user ignored.

use super::*;
use crate::logins::{ItemDraft, UrlDraft};
use crate::{LinkConfidence, LinkOutcome, LinkPair, LinkSuggestion, LinkSuggestions, MAX_IGNORED_LINKS, MAX_LINK_PAIRS, Matching};

/// Add the account `issuer` and `account`, with a secret of its own.
fn add(h: &Harness, issuer: &str, account: &str) -> Uuid {
    const BASE32: &[u8] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
    let secret: String =
        format!("{issuer}/{account}").bytes().cycle().take(16).enumerate().map(|(i, b)| char::from(BASE32[(usize::from(b) + i) % 32])).collect();
    let uri = if issuer.is_empty() { format!("otpauth://totp/{account}?secret={secret}") } else { otpauth(issuer, account, &secret) };
    h.core.add_uri(&uri).unwrap()
}

fn login(title: &str, url: &str, username: &str) -> ItemDraft {
    let urls = if url.is_empty() { Vec::new() } else { vec![UrlDraft { url: url.into(), matching: Matching::Domain }] };
    ItemDraft { title: title.into(), username: username.into(), urls, ..ItemDraft::default() }
}

fn pair(item_id: Uuid, entry_id: Uuid) -> LinkPair {
    LinkPair { item_id, entry_id }
}

fn suggestion(item_id: Uuid, entry_id: Uuid, confidence: LinkConfidence, ambiguous: bool) -> LinkSuggestion {
    LinkSuggestion { item_id, entry_id, confidence, ambiguous, selected_by_default: confidence != LinkConfidence::Low && !ambiguous }
}

/// The pairs this device ignores, as the vault keeps them.
fn ignored(h: &Harness) -> Vec<(Uuid, Uuid)> {
    h.core.data().local.map(|l| l.item_view.ignored_links.iter().map(|link| (link.item, link.entry)).collect()).unwrap_or_default()
}

fn link_of(core: &Core, item: Uuid) -> Option<Uuid> {
    core.items_list().unwrap().into_iter().find(|i| i.id == item).unwrap().totp_entry
}

/// The vault file can no longer be written: a write fails, and a command that writes nothing
/// still succeeds.
fn break_the_vault_file(h: &Harness) {
    fs::remove_file(h.vault_path()).unwrap();
    fs::create_dir(h.vault_path()).unwrap();
}

#[tokio::test(start_paused = true)]
async fn the_suggestions_name_the_logins_and_codes_that_seem_to_belong_together() {
    let h = Harness::unlocked().await;
    let github = add(&h, "GitHub", "octocat");
    let bank = add(&h, "Bank", "me");
    let mail = add(&h, "", "alice@example.com");
    let code = h.core.item_add(login("Code", "https://github.com/login", "octocat")).unwrap();
    let money = h.core.item_add(login("Bank", "", "")).unwrap();
    let inbox = h.core.item_add(login("Inbox", "", "alice@example.com")).unwrap();
    let view = h.core.link_suggestions().unwrap();
    assert_eq!(
        view,
        LinkSuggestions {
            suggestions: vec![
                suggestion(code, github, LinkConfidence::High, false),
                suggestion(money, bank, LinkConfidence::Medium, false),
                suggestion(inbox, mail, LinkConfidence::Low, false),
            ],
            ignored: 0,
        }
    );
    let text = serde_json::to_string(&view).unwrap();
    assert!(text.contains(r#""confidence":"high""#) && text.contains(r#""selected_by_default":true"#), "{text}");
    h.core.lock_vault();
    assert_eq!(code_err(h.core.link_suggestions()), ErrorCode::Locked);
}

#[tokio::test(start_paused = true)]
async fn linking_the_chosen_pairs_is_one_write_that_a_restart_keeps() {
    let h = Harness::unlocked().await;
    let github = add(&h, "GitHub", "octocat");
    let bank = add(&h, "Bank", "me");
    let code = h.core.item_add(login("Code", "github.com", "octocat")).unwrap();
    let money = h.core.item_add(login("Bank", "", "me")).unwrap();
    let before = h.core.data().items;
    let rev = h.core.state().items_rev;
    let outcome = h.core.link_suggestions_apply(&[pair(code, github), pair(money, bank)]).unwrap();
    assert_eq!(outcome, LinkOutcome { linked: 2, skipped: 0 });
    assert_eq!(h.core.state().items_rev, rev.wrapping_add(1), "one change of the logins");
    assert_eq!((link_of(&h.core, code), link_of(&h.core, money)), (Some(github), Some(bank)));
    // Each link is a new write of the login's metadata, so that it syncs.
    for item in h.core.data().items {
        let old = before.iter().find(|i| i.id == item.id).unwrap();
        assert!(item.stamp > old.stamp && item.mwid != old.mwid, "{}", item.title);
    }
    assert!(h.core.link_suggestions().unwrap().suggestions.is_empty(), "nothing left to suggest");
    let restarted = h.restart();
    restarted.unlock(pw(MASTER)).await.unwrap();
    assert_eq!((link_of(&restarted, code), link_of(&restarted, money)), (Some(github), Some(bank)), "kept in the vault");
}

#[tokio::test(start_paused = true)]
async fn linking_skips_what_cannot_be_linked_and_refuses_a_login_twice() {
    let h = Harness::unlocked().await;
    let github = add(&h, "GitHub", "octocat");
    let work = add(&h, "Work", "me");
    let free = h.core.item_add(login("Code", "github.com", "octocat")).unwrap();
    let other = h.core.item_add(login("Other", "", "")).unwrap();
    let linked = h.core.item_add(ItemDraft { totp_entry: Some(work), ..login("Linked", "", "") }).unwrap();
    let later = h.core.item_add(login("Later", "", "")).unwrap();
    let card = h.core.item_add(login("Card", "", "")).unwrap();
    h.core.edit_data(|data| {
        for item in &mut data.items {
            if item.id == later {
                item.extra.insert("later".into(), serde_json::json!(true));
            }
            if item.id == card {
                item.kind = crate::Lenient::Unknown("bank_card".into());
            }
        }
    });
    // Two pairs for one login, or too many pairs: refused, and nothing changes.
    let items = h.core.data().items;
    let rev = h.core.state().items_rev;
    assert_eq!(code_err(h.core.link_suggestions_apply(&[pair(free, github), pair(other, work), pair(free, work)])), ErrorCode::ItemInvalid);
    assert_eq!(code_err(h.core.link_suggestions_apply(&vec![pair(free, github); MAX_LINK_PAIRS + 1])), ErrorCode::ItemInvalid);
    assert_eq!((h.core.data().items, h.core.state().items_rev), (items, rev));
    // A login gone, linked already, of a later kind or holding a later value, or an account gone.
    let pairs = [pair(free, github), pair(Uuid::new_v4(), github), pair(linked, github), pair(later, github), pair(card, github), pair(other, Uuid::new_v4())];
    assert_eq!(h.core.link_suggestions_apply(&pairs).unwrap(), LinkOutcome { linked: 1, skipped: 5 });
    assert_eq!(h.core.state().items_rev, rev.wrapping_add(1));
    assert_eq!((link_of(&h.core, free), link_of(&h.core, linked), link_of(&h.core, other)), (Some(github), Some(work), None));
    // Nothing to link writes nothing: the vault file could not take it.
    break_the_vault_file(&h);
    assert_eq!(h.core.link_suggestions_apply(&[pair(linked, github), pair(free, work)]).unwrap(), LinkOutcome { linked: 0, skipped: 2 });
    assert_eq!(h.core.link_suggestions_apply(&[]).unwrap(), LinkOutcome::default());
    assert_eq!(h.core.state().items_rev, rev.wrapping_add(1));
}

#[tokio::test(start_paused = true)]
async fn an_ignored_suggestion_is_kept_on_this_device_and_the_logins_do_not_change() {
    let h = Harness::unlocked().await;
    let github = add(&h, "GitHub", "octocat");
    let dotcom = add(&h, "github.com", "octocat");
    let mail = add(&h, "Mail", "me");
    let code = h.core.item_add(login("Code", "github.com", "octocat")).unwrap();
    let inbox = h.core.item_add(login("Mail", "", "me")).unwrap();
    let suggested = h.core.link_suggestions().unwrap().suggestions;
    assert_eq!(suggested[..2], [suggestion(code, github, LinkConfidence::High, true), suggestion(code, dotcom, LinkConfidence::High, true)]);
    let rev = h.core.state().items_rev;
    // Each pair once, and only pairs of a login and an account that are there.
    h.core.link_suggestions_ignore(&[pair(code, github), pair(code, github), pair(code, Uuid::new_v4()), pair(Uuid::new_v4(), github)]).unwrap();
    assert_eq!(ignored(&h), [(code, github)]);
    assert_eq!(h.core.state().items_rev, rev, "no change of the logins");
    let view = h.core.link_suggestions().unwrap();
    assert_eq!(view.suggestions, [suggestion(code, dotcom, LinkConfidence::High, false), suggestion(inbox, mail, LinkConfidence::High, false)]);
    assert_eq!(view.ignored, 1);
    assert_eq!(code_err(h.core.link_suggestions_ignore(&vec![pair(code, github); MAX_LINK_PAIRS + 1])), ErrorCode::ItemInvalid);
    // Kept in the vault's local part.
    let restarted = h.restart();
    restarted.unlock(pw(MASTER)).await.unwrap();
    assert_eq!(restarted.link_suggestions().unwrap(), view);
    // A pair whose login is linked since goes at the next change of the list.
    h.core.link_suggestions_apply(&[pair(code, dotcom)]).unwrap();
    assert_eq!(ignored(&h), [(code, github)]);
    h.core.link_suggestions_ignore(&[pair(inbox, mail)]).unwrap();
    assert_eq!(ignored(&h), [(inbox, mail)]);
    // So does one whose account is gone.
    h.core.delete_entry(mail).unwrap();
    h.core.link_suggestions_ignore(&[pair(inbox, github)]).unwrap();
    assert_eq!(ignored(&h), [(inbox, github)]);
    // Ignoring what is ignored already writes nothing.
    break_the_vault_file(&h);
    h.core.link_suggestions_ignore(&[pair(inbox, github)]).unwrap();
}

#[tokio::test(start_paused = true)]
async fn the_ignored_list_keeps_the_newest_thousand() {
    let h = Harness::unlocked().await;
    add(&h, "GitHub", "octocat");
    h.core.edit_data(|data| {
        let first = data.entries[0].clone();
        for n in 0..MAX_IGNORED_LINKS {
            data.entries.push(crate::Entry { id: Uuid::new_v4(), account: format!("user{n}"), ..first.clone() });
        }
    });
    let code = h.core.item_add(login("Code", "", "")).unwrap();
    let entries: Vec<Uuid> = h.core.data().entries.iter().map(|e| e.id).collect();
    assert_eq!(entries.len(), MAX_IGNORED_LINKS + 1);
    let pairs: Vec<LinkPair> = entries.iter().map(|entry| pair(code, *entry)).collect();
    h.core.link_suggestions_ignore(&pairs).unwrap();
    let kept = ignored(&h);
    assert_eq!(kept.len(), MAX_IGNORED_LINKS);
    assert_eq!((kept[0].1, kept[MAX_IGNORED_LINKS - 1].1), (entries[1], entries[MAX_IGNORED_LINKS]), "the oldest went");
}

#[tokio::test(start_paused = true)]
async fn showing_the_ignored_suggestions_again_empties_the_list() {
    let h = Harness::unlocked().await;
    let github = add(&h, "GitHub", "octocat");
    let code = h.core.item_add(login("Code", "github.com", "octocat")).unwrap();
    h.core.link_suggestions_ignore(&[pair(code, github)]).unwrap();
    assert_eq!(h.core.link_suggestions().unwrap(), LinkSuggestions { suggestions: Vec::new(), ignored: 1 });
    let rev = h.core.state().items_rev;
    h.core.link_suggestions_restore().unwrap();
    assert!(ignored(&h).is_empty());
    assert_eq!(h.core.state().items_rev, rev);
    assert_eq!(h.core.link_suggestions().unwrap().suggestions, [suggestion(code, github, LinkConfidence::High, false)]);
    let restarted = h.restart();
    restarted.unlock(pw(MASTER)).await.unwrap();
    assert_eq!(restarted.link_suggestions().unwrap().ignored, 0, "kept in the vault");
    // An empty list writes nothing.
    break_the_vault_file(&h);
    h.core.link_suggestions_restore().unwrap();
    h.core.lock_vault();
    assert_eq!(code_err(h.core.link_suggestions_restore()), ErrorCode::Locked);
}

#[tokio::test(start_paused = true)]
async fn a_failed_write_puts_the_logins_and_the_ignored_list_back() {
    let h = Harness::unlocked().await;
    let github = add(&h, "GitHub", "octocat");
    let bank = add(&h, "Bank", "me");
    let code = h.core.item_add(login("Code", "github.com", "octocat")).unwrap();
    let money = h.core.item_add(login("Bank", "", "me")).unwrap();
    h.core.link_suggestions_ignore(&[pair(money, bank)]).unwrap();
    let (items, rev) = (h.core.data().items, h.core.state().items_rev);
    break_the_vault_file(&h);
    assert!(h.core.link_suggestions_apply(&[pair(code, github)]).is_err());
    assert_eq!((h.core.data().items, h.core.state().items_rev), (items, rev), "the logins as they were");
    assert!(h.core.link_suggestions_ignore(&[pair(code, github)]).is_err());
    assert!(h.core.link_suggestions_restore().is_err());
    assert_eq!(ignored(&h), [(money, bank)], "the list as it was");
}
