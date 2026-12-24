use lockra_otp::uri;
use lockra_sync::Hlc;
use lockra_transfer::Origin;
use serde_json::{Map, json};
use zeroize::Zeroizing;

use super::LinkConfidence::{High, Low, Medium};
use super::*;
use crate::item::UrlRule;

fn id(n: u128) -> Uuid {
    Uuid::from_u128(n)
}

/// An account (a code) named `issuer` and `account`.
fn code(n: u128, issuer: &str, account: &str) -> Entry {
    let auth = uri::parse("otpauth://totp/x?secret=JBSWY3DPEHPK3PXP").unwrap();
    let mut entry = Entry::from_auth(auth, Origin::Uri, 0);
    entry.id = id(n);
    entry.issuer = issuer.into();
    entry.account = account.into();
    entry
}

/// A login for `urls`, with this user name and email address (none when empty).
fn login(n: u128, title: &str, urls: &[&str], username: &str, email: &str) -> VaultItem {
    let mut item = VaultItem::login(id(n), 0, Hlc::default(), 0);
    item.title = title.into();
    item.urls = urls.iter().map(|url| UrlRule { url: (*url).into(), matching: Lenient::Known(Matching::Domain), extra: Map::new() }).collect();
    for (field, purpose, value) in [(1000 + n, Purpose::Username, username), (2000 + n, Purpose::Email, email)] {
        if !value.is_empty() {
            item.write_field(id(field), purpose, Hlc::default(), 1, 0, |f| f.value = Zeroizing::new(value.to_owned()));
        }
    }
    item
}

fn ignore(item: u128, entry: u128) -> IgnoredLink {
    IgnoredLink { item: id(item), entry: id(entry) }
}

/// The suggestions as (login, account, level, ambiguous, ticked).
fn rows(entries: &[Entry], items: &[VaultItem], ignored: &[IgnoredLink]) -> Vec<(u128, u128, LinkConfidence, bool, bool)> {
    suggest(entries, items, ignored)
        .suggestions
        .iter()
        .map(|s| (s.item_id.as_u128(), s.entry_id.as_u128(), s.confidence, s.ambiguous, s.selected_by_default))
        .collect()
}

#[test]
fn names_compare_by_their_letters_and_digits_and_accounts_by_their_case_folded_text() {
    assert_eq!(name_key("Git-Hub 2"), "github2");
    assert_eq!(name_key("控制台"), "控制台");
    assert_eq!(tokens("AWS 控制台 (prod)"), ["aws", "控制台", "prod"]);
    // Chinese, Japanese and Korean text written against Latin letters is a word of its own; a
    // run of Chinese characters stays one word, and so does a Latin word with accents.
    assert_eq!(tokens("GitHub账号"), ["github", "账号"]);
    assert_eq!(tokens("AWS控制台2"), ["aws", "控制台", "2"]);
    assert_eq!(tokens("网上银行"), ["网上银行"]);
    assert_eq!(tokens("Café Crème"), ["café", "crème"]);
    assert!(tokens(" - ").is_empty());
    assert_eq!(account_key("  Me@Example.COM "), "me@example.com");
}

#[test]
fn a_github_code_and_a_login_for_github_com_of_the_same_user_are_a_sure_pair() {
    let entries = [code(1, "GitHub", "octocat")];
    let items = [login(100, "Code", &["https://github.com/login"], "Octocat ", "")];
    assert_eq!(rows(&entries, &items, &[]), [(100, 1, High, false, true)]);
    // The email address counts as the account too.
    let entries = [code(2, "GitHub", "OctoCat@Example.com")];
    let items = [login(101, "Code", &["github.com"], "octocat", "octocat@example.com")];
    assert_eq!(rows(&entries, &items, &[]), [(101, 2, High, false, true)]);
}

#[test]
fn an_aws_code_matches_a_login_for_a_host_under_amazon_com() {
    let items = [login(100, "Console", &["https://signin.aws.amazon.com/console"], "admin", "")];
    assert_eq!(rows(&[code(1, "AWS", "admin")], &items, &[]), [(100, 1, High, false, true)]);
    // Each label before the public suffix is a name of the site; the suffix is none.
    assert_eq!(rows(&[code(2, "Amazon", "admin")], &items, &[]), [(100, 2, High, false, true)]);
    assert_eq!(rows(&[code(3, "Signin", "")], &items, &[]), [(100, 3, Medium, false, true)]);
    assert!(rows(&[code(4, "com", "")], &items, &[]).is_empty());
}

#[test]
fn a_login_named_with_the_issuer_as_a_word_matches() {
    let items = [login(100, "AWS 控制台", &[], "root", "")];
    assert_eq!(rows(&[code(1, "AWS", "")], &items, &[]), [(100, 1, Medium, false, true)]);
    // The other way round: the login's name is words of the issuer's.
    let items = [login(101, "Proton", &[], "me", "")];
    assert_eq!(rows(&[code(2, "Proton Mail", "me")], &items, &[]), [(101, 2, High, false, true)]);
    // The same letters, whatever the case and the signs between them.
    let items = [login(102, "gitlab", &[], "me", "")];
    assert_eq!(rows(&[code(3, "Git-Lab", "me")], &items, &[]), [(102, 3, High, false, true)]);
    // A part of a word is not the word, and a word of two letters says too little.
    assert!(rows(&[code(4, "Git", "")], &[login(103, "GitHub", &[], "me", "")], &[]).is_empty());
    assert!(rows(&[code(5, "AW", "")], &[login(104, "AW Console", &[], "me", "")], &[]).is_empty());
    assert!(rows(&[code(6, "AW Console", "")], &[login(105, "AW", &[], "me", "")], &[]).is_empty());
    // A name written against Latin letters, and a Chinese name of two characters, are words.
    let items = [login(107, "GitHub账号", &[], "octocat", "")];
    assert_eq!(rows(&[code(8, "GitHub", "octocat")], &items, &[]), [(107, 8, High, false, true)]);
    let items = [login(108, "京东 购物", &[], "me", "")];
    assert_eq!(rows(&[code(9, "京东", "me")], &items, &[]), [(108, 9, High, false, true)]);
    // One Chinese character says too little, and a part of a run of them is no word.
    assert!(rows(&[code(10, "云", "")], &[login(109, "云 服务", &[], "me", "")], &[]).is_empty());
    assert!(rows(&[code(11, "银行", "")], &[login(110, "网上银行", &[], "me", "")], &[]).is_empty());
    // A login with no name matches nothing by its name.
    assert!(rows(&[code(7, "Mail", "")], &[login(106, "", &[], "me", "")], &[]).is_empty());
}

#[test]
fn an_issuer_that_is_a_domain_matches_a_login_for_that_site() {
    let items = [login(100, "Portal", &["login.example.com/sso"], "me", "")];
    assert_eq!(rows(&[code(1, "example.com", "me")], &items, &[]), [(100, 1, High, false, true)]);
    assert_eq!(rows(&[code(2, "www.example.com", "")], &items, &[]), [(100, 2, Medium, false, true)], "a host of the site");
    assert!(rows(&[code(3, "example.org", "")], &items, &[]).is_empty(), "another site of the same name");
    assert!(rows(&[code(4, "Example Inc.", "")], &items, &[]).is_empty(), "a dot that makes no address");
}

#[test]
fn an_address_or_a_host_without_a_suffix_is_one_label() {
    let items = [login(100, "Router", &["http://192.168.1.1:8080/"], "", ""), login(101, "Dev", &["localhost:3000"], "", "")];
    let entries = [code(1, "192.168.1.1", ""), code(2, "localhost", ""), code(3, "192", "")];
    assert_eq!(rows(&entries, &items, &[]), [(101, 2, Medium, false, true), (100, 1, Medium, false, true)]);
}

#[test]
fn the_same_site_with_another_account_is_no_pair() {
    let items = [login(100, "GitHub", &["github.com"], "hubot", "hubot@example.com")];
    assert!(rows(&[code(1, "GitHub", "octocat")], &items, &[]).is_empty());
}

#[test]
fn an_account_missing_on_one_side_is_a_likely_pair() {
    let items = [login(100, "Code", &["github.com"], "octocat", "")];
    assert_eq!(rows(&[code(1, "GitHub", "")], &items, &[]), [(100, 1, Medium, false, true)]);
    let items = [login(101, "GitHub", &[], "", "")];
    assert_eq!(rows(&[code(2, "GitHub", "octocat")], &items, &[]), [(101, 2, Medium, false, true)]);
}

#[test]
fn two_codes_at_the_best_level_are_both_shown_and_neither_is_ticked() {
    let entries = [code(2, "github.com", "octocat"), code(1, "GitHub", "octocat")];
    let items = [login(100, "Code", &["github.com"], "octocat", "")];
    assert_eq!(rows(&entries, &items, &[]), [(100, 1, High, true, false), (100, 2, High, true, false)]);
    let entries = [code(3, "GitHub", ""), code(4, "github.com", "")];
    assert_eq!(rows(&entries, &items, &[]), [(100, 3, Medium, true, false), (100, 4, Medium, true, false)]);
}

#[test]
fn a_logins_weaker_pairs_go_when_a_better_one_is_there() {
    let items = [login(100, "Code", &["github.com"], "octocat", "")];
    let entries = [code(1, "GitHub", ""), code(2, "GitHub", "octocat")];
    assert_eq!(rows(&entries, &items, &[]), [(100, 2, High, false, true)]);
    // A pair by the account alone goes when the login has one by the issuer.
    let entries = [code(1, "GitHub", ""), code(3, "", "octocat")];
    assert_eq!(rows(&entries, &items, &[]), [(100, 1, Medium, false, true)]);
}

#[test]
fn an_account_alone_suggests_a_code_without_an_issuer_unticked() {
    let items = [login(100, "Mail", &["mail.example.net"], "", "Alice@example.com")];
    assert_eq!(rows(&[code(1, "", "alice@example.com")], &items, &[]), [(100, 1, Low, false, false)]);
    // Or of another issuer, when no login is for that issuer.
    assert_eq!(rows(&[code(2, "Shop", "alice@example.com")], &items, &[]), [(100, 2, Low, false, false)]);
}

#[test]
fn one_email_address_of_two_logins_or_two_codes_suggests_nothing() {
    let items = [login(100, "Mail", &[], "", "alice@example.com"), login(101, "Shop", &[], "alice@example.com", "")];
    assert!(rows(&[code(1, "", "alice@example.com")], &items, &[]).is_empty());
    let entries = [code(1, "", "alice@example.com"), code(2, "Other", "alice@example.com")];
    assert!(rows(&entries, &items[..1], &[]).is_empty());
}

#[test]
fn a_code_that_has_a_partner_gets_no_pair_by_its_account_alone() {
    let mail = login(101, "Mail", &[], "alice@example.com", "");
    // A login for its site, of another account.
    let entries = [code(1, "GitHub", "alice@example.com")];
    assert!(rows(&entries, &[login(100, "Code", &["github.com"], "octocat", ""), mail.clone()], &[]).is_empty());
    // A login linked to it.
    let mut linked = login(102, "Old", &[], "", "");
    linked.totp_entry = Some(id(1));
    assert!(rows(&[code(1, "Bank", "alice@example.com")], &[linked, mail.clone()], &[]).is_empty());
    // A login for its site that this version cannot change.
    let mut later = login(103, "Code", &["github.com"], "alice@example.com", "");
    later.extra.insert("later".into(), json!(true));
    assert!(rows(&entries, &[later, mail], &[]).is_empty());
}

#[test]
fn a_linked_login_is_no_candidate() {
    let mut item = login(100, "Code", &["github.com"], "octocat", "");
    item.totp_entry = Some(id(2));
    assert!(rows(&[code(1, "GitHub", "octocat"), code(2, "Work", "x")], &[item], &[]).is_empty());
}

#[test]
fn a_link_to_a_code_that_is_gone_counts_as_none() {
    let mut item = login(100, "Code", &["github.com"], "octocat", "");
    item.totp_entry = Some(id(99));
    assert_eq!(rows(&[code(1, "GitHub", "octocat")], &[item], &[]), [(100, 1, High, false, true)]);
}

#[test]
fn a_login_holding_what_a_later_lockra_wrote_is_no_candidate() {
    let entries = [code(1, "GitHub", "octocat")];
    let mut item = login(100, "Code", &["github.com"], "octocat", "");
    item.extra.insert("later".into(), json!(1));
    assert!(rows(&entries, &[item], &[]).is_empty());
    let mut item = login(101, "Code", &["github.com"], "octocat", "");
    item.urls[0].matching = Lenient::Unknown("glob".into());
    assert!(rows(&entries, &[item], &[]).is_empty());
}

#[test]
fn regex_urls_are_left_out() {
    let mut item = login(100, "Code", &["https://github.com/.*"], "octocat", "");
    assert_eq!(rows(&[code(1, "GitHub", "")], std::slice::from_ref(&item), &[]), [(100, 1, Medium, false, true)]);
    item.urls[0].matching = Lenient::Known(Matching::Regex);
    assert!(rows(&[code(1, "GitHub", "")], &[item], &[]).is_empty());
}

#[test]
fn items_of_a_later_kind_are_left_out() {
    let mut card = login(100, "GitHub", &["github.com"], "alice@example.com", "");
    card.kind = Lenient::Unknown("bank_card".into());
    let mail = login(101, "Mail", &[], "alice@example.com", "");
    // The card is no candidate, and no partner of the code either.
    assert_eq!(rows(&[code(1, "GitHub", "alice@example.com")], &[card, mail], &[]), [(101, 1, Low, false, false)]);
}

#[test]
fn ignored_pairs_go_before_the_choice_is_made() {
    let entries = [code(1, "GitHub", "octocat"), code(2, "github.com", "octocat")];
    let items = [login(100, "Code", &["github.com"], "octocat", "")];
    let ignored = [ignore(100, 1)];
    assert_eq!(rows(&entries, &items, &ignored), [(100, 2, High, false, true)], "the one left is ticked");
    assert_eq!(suggest(&entries, &items, &ignored).ignored, 1);
    // With both ignored, the login's account alone suggests nothing: the codes have a partner.
    let both = [ignore(100, 1), ignore(100, 2)];
    let view = suggest(&entries, &items, &both);
    assert_eq!((view.suggestions.len(), view.ignored), (0, 2));
}

#[test]
fn the_ignored_count_is_of_the_pairs_that_would_be_shown() {
    let entries = [code(1, "GitHub", "octocat"), code(2, "Bank", "me")];
    let items = [login(100, "Code", &["github.com"], "octocat", ""), login(101, "Bank", &[], "me", "")];
    let ignored = [ignore(100, 1), ignore(101, 2), ignore(100, 2), ignore(102, 1), ignore(100, 1)];
    let view = suggest(&entries, &items, &ignored);
    assert_eq!(view, LinkSuggestions { suggestions: Vec::new(), ignored: 2 });
    assert_eq!(suggest(&entries, &items, &[]).ignored, 0);
}

#[test]
fn suggestions_come_in_one_order_whatever_the_vaults_order() {
    let mut entries = vec![code(1, "GitHub", "octocat"), code(2, "Bank", ""), code(3, "", "zed@example.com"), code(4, "gitlab", "me"), code(5, "GitLab", "Me")];
    let mut items = vec![
        login(104, "Code", &["github.com"], "octocat", ""),
        login(100, "bank", &[], "me", ""),
        login(101, "Code", &["github.com"], "octocat", ""),
        login(102, "Mail", &[], "zed@example.com", ""),
        login(103, "Alpha", &["gitlab.com"], "me", ""),
    ];
    let expected = [
        (103, 4, High, true, false),
        (103, 5, High, true, false),
        (101, 1, High, false, true),
        (104, 1, High, false, true),
        (100, 2, Medium, false, true),
        (102, 3, Low, false, false),
    ];
    assert_eq!(rows(&entries, &items, &[]), expected);
    entries.reverse();
    items.reverse();
    assert_eq!(rows(&entries, &items, &[]), expected);
}

#[test]
fn the_ignored_list_keeps_each_live_pair_once_and_the_newest() {
    let entries = [code(1, "A", ""), code(2, "B", "")];
    let mut linked = login(101, "Linked", &[], "", "");
    linked.totp_entry = Some(id(2));
    let mut dangling = login(102, "Dangling", &[], "", "");
    dangling.totp_entry = Some(id(99));
    let items = [login(100, "Free", &[], "", ""), linked, dangling];
    let list = vec![ignore(100, 1), ignore(100, 1), ignore(100, 3), ignore(103, 1), ignore(101, 1), ignore(102, 2)];
    assert_eq!(kept_ignored(list, &entries, &items), [ignore(100, 1), ignore(102, 2)]);
    // Past the most it keeps, the oldest go first.
    let many: Vec<Entry> = (1..=1001).map(|n| code(n, "A", "")).collect();
    let list: Vec<IgnoredLink> = (1..=1001).map(|n| ignore(100, n)).collect();
    let kept = kept_ignored(list, &many, &items[..1]);
    assert_eq!(kept.len(), MAX_IGNORED_LINKS);
    assert_eq!((kept[0], kept[999]), (ignore(100, 2), ignore(100, 1001)));
}
