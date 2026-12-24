//! Link suggestions: which logins and which accounts (the codes) seem to belong together, so that
//! the user can link them at once instead of one login at a time. Pure: the vault's entries and
//! logins in, the suggestions out; nothing here reads or writes a file.
//!
//! A code's issuer is compared with a login's sites (an issuer that is a domain, or one of the
//! labels of a login's host before its public suffix), its name and the words of its name; the
//! code's account with the login's user name and email address. Three levels come of it:
//! - high: the issuer and the account match;
//! - medium: the issuer matches, and one side has no account;
//! - low: only the account matches, for a code no login is linked to or matches by its issuer,
//!   and only when neither the login nor the code has another such pair.
//!
//! High and medium suggestions are ticked unless their login has several of them.

use std::collections::{HashMap, HashSet};
use std::net::Ipv4Addr;

use lockra_autofill::WebUrl;
use serde::{Deserialize, Serialize};
use uuid::Uuid;

use crate::entry::Entry;
use crate::item::{IgnoredLink, ItemKind, Matching, Purpose, VaultItem};
use crate::lenient::Lenient;
use crate::logins::holds_later_values;

/// The most ignored suggestions this device keeps; past it, the oldest go first.
pub const MAX_IGNORED_LINKS: usize = 1000;
/// The most pairs one command takes.
pub const MAX_LINK_PAIRS: usize = 10_000;

/// How sure a suggestion is.
#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum LinkConfidence {
    /// The issuer and the account match.
    High,
    /// The issuer matches; one side has no account.
    Medium,
    /// Only the account matches.
    Low,
}

/// A login and an account that seem to belong together.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct LinkSuggestion {
    /// The login.
    pub item_id: Uuid,
    /// The account (an entry's id).
    pub entry_id: Uuid,
    /// How sure it is.
    pub confidence: LinkConfidence,
    /// The login has other suggestions of the same level: the user picks one.
    pub ambiguous: bool,
    /// Ticked when the list opens.
    pub selected_by_default: bool,
}

/// What `link_suggestions` answers.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize)]
pub struct LinkSuggestions {
    /// The suggestions: the high ones first, then the medium, then the low; a login's together.
    pub suggestions: Vec<LinkSuggestion>,
    /// How many suggestions the user ignored on this device (those that would be shown again).
    pub ignored: usize,
}

/// A login and the account to link it to, as the webview names them.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize)]
pub struct LinkPair {
    /// The login.
    pub item_id: Uuid,
    /// The account (an entry's id).
    pub entry_id: Uuid,
}

/// What `link_suggestions_apply` did.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize)]
pub struct LinkOutcome {
    /// Logins linked to their account.
    pub linked: u32,
    /// Pairs left out: the login or the account is gone, the login is linked already or holds
    /// what a later Lockra wrote.
    pub skipped: u32,
}

/// The suggestions for `entries` and `items`, without the pairs `ignored` holds.
pub(crate) fn suggest(entries: &[Entry], items: &[VaultItem], ignored: &[IgnoredLink]) -> LinkSuggestions {
    let found = Found::new(entries, items);
    let stored: HashSet<(Uuid, Uuid)> = ignored.iter().map(|link| (link.item, link.entry)).collect();
    // The ignored pairs that would be shown: one the vault no longer suggests is not counted.
    let ignored = found.select(&HashSet::new()).iter().filter(|s| stored.contains(&(s.item_id, s.entry_id))).count();
    LinkSuggestions { suggestions: found.select(&stored), ignored }
}

/// The ignored list as it is kept: each pair once, only those whose login and account are still
/// there and whose login is not linked to an account, the newest [`MAX_IGNORED_LINKS`].
pub(crate) fn kept_ignored(list: Vec<IgnoredLink>, entries: &[Entry], items: &[VaultItem]) -> Vec<IgnoredLink> {
    let codes: HashSet<Uuid> = entries.iter().map(|e| e.id).collect();
    let unlinked: HashSet<Uuid> = items.iter().filter(|i| i.totp_entry.is_none_or(|e| !codes.contains(&e))).map(|i| i.id).collect();
    let mut seen = HashSet::new();
    let mut kept: Vec<IgnoredLink> =
        list.into_iter().filter(|link| codes.contains(&link.entry) && unlinked.contains(&link.item) && seen.insert((link.item, link.entry))).collect();
    let over = kept.len().saturating_sub(MAX_IGNORED_LINKS);
    kept.drain(..over);
    kept
}

/// How a code's account compares with a login's user name and email address.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum Relation {
    /// The code's account is one of them.
    Equal,
    /// The code has no account, or the login has none.
    OneEmpty,
    /// Both have one, and they differ: another account of the same site.
    Differ,
}

/// A code as the matching reads it.
struct Code<'a> {
    entry: &'a Entry,
    issuer_key: String,
    issuer_tokens: Vec<String>,
    /// The site the issuer names, when it is a domain (`example.com`).
    issuer_site: Option<String>,
    account: String,
}

impl<'a> Code<'a> {
    fn of(entry: &'a Entry) -> Self {
        let issuer_site = if entry.issuer.contains('.') { WebUrl::parse_saved(&entry.issuer).map(|url| url.site().to_owned()) } else { None };
        Self { entry, issuer_key: name_key(&entry.issuer), issuer_tokens: tokens(&entry.issuer), issuer_site, account: account_key(&entry.account) }
    }
}

/// A login as the matching reads it.
struct Login<'a> {
    item: &'a VaultItem,
    title_key: String,
    title_tokens: Vec<String>,
    /// The sites of its URLs (a regular expression names none).
    sites: Vec<String>,
    /// The labels of its URLs' hosts before their public suffix, as names.
    labels: Vec<String>,
    /// Its user name and email address, the empty ones left out.
    accounts: Vec<String>,
}

impl<'a> Login<'a> {
    fn of(item: &'a VaultItem) -> Self {
        let urls: Vec<WebUrl> = item.urls.iter().filter(|u| u.rule() != Matching::Regex).filter_map(|u| WebUrl::parse_saved(&u.url)).collect();
        let accounts = [Purpose::Username, Purpose::Email]
            .into_iter()
            .filter_map(|purpose| item.field_of(purpose))
            .map(|f| account_key(&f.value))
            .filter(|a| !a.is_empty());
        Self {
            item,
            title_key: name_key(&item.title),
            title_tokens: tokens(&item.title),
            sites: urls.iter().map(|url| url.site().to_owned()).collect(),
            labels: urls.iter().flat_map(host_labels).collect(),
            accounts: accounts.collect(),
        }
    }

    /// The code's issuer is this login's: the site of one of its URLs, a label of one of their
    /// hosts, its name, or a run of the words of its name (or its name a run of the issuer's).
    fn site_match(&self, code: &Code) -> bool {
        let issuer = &code.issuer_key;
        !issuer.is_empty()
            && (code.issuer_site.as_ref().is_some_and(|site| self.sites.contains(site))
                || self.labels.contains(issuer)
                || (!self.title_key.is_empty() && *issuer == self.title_key)
                || (weight(issuer) >= 3 && run_of(&code.issuer_tokens, &self.title_tokens))
                || (weight(&self.title_key) >= 3 && run_of(&self.title_tokens, &code.issuer_tokens)))
    }

    fn relation(&self, code: &Code) -> Relation {
        if !code.account.is_empty() && self.accounts.contains(&code.account) {
            Relation::Equal
        } else if code.account.is_empty() || self.accounts.is_empty() {
            Relation::OneEmpty
        } else {
            Relation::Differ
        }
    }
}

/// Every pair a login could be suggested with, before the ignored ones go and each login keeps
/// its best.
struct Found<'a> {
    logins: Vec<Login<'a>>,
    codes: Vec<Code<'a>>,
    /// The login's and the code's indexes, and the level: the high and medium pairs of the
    /// candidates (logins not linked to an account, that this version can change), and their low
    /// pairs with the codes that have no partner: no login (candidate or not, of a kind this
    /// version knows) is linked to the code or matches it by its issuer.
    pairs: Vec<(usize, usize, LinkConfidence)>,
}

impl<'a> Found<'a> {
    fn new(entries: &'a [Entry], items: &'a [VaultItem]) -> Self {
        let codes: Vec<Code> = entries.iter().map(Code::of).collect();
        let index: HashMap<Uuid, usize> = codes.iter().enumerate().map(|(c, code)| (code.entry.id, c)).collect();
        let logins: Vec<Login> = items.iter().filter(|item| item.kind == Lenient::Known(ItemKind::Login)).map(Login::of).collect();
        let mut partnered = vec![false; codes.len()];
        let (mut pairs, mut low) = (Vec::new(), Vec::new());
        for (l, login) in logins.iter().enumerate() {
            // A link to an account that is gone is none.
            let linked = login.item.totp_entry.and_then(|entry| index.get(&entry).copied());
            if let Some(c) = linked {
                partnered[c] = true;
            }
            let candidate = linked.is_none() && !holds_later_values(login.item);
            for (c, code) in codes.iter().enumerate() {
                let site = login.site_match(code);
                partnered[c] |= site;
                if !candidate {
                    continue;
                }
                match (site, login.relation(code)) {
                    (true, Relation::Equal) => pairs.push((l, c, LinkConfidence::High)),
                    (true, Relation::OneEmpty) => pairs.push((l, c, LinkConfidence::Medium)),
                    (false, Relation::Equal) => low.push((l, c)),
                    _ => {}
                }
            }
        }
        pairs.extend(low.into_iter().filter(|&(_, c)| !partnered[c]).map(|(l, c)| (l, c, LinkConfidence::Low)));
        Self { logins, codes, pairs }
    }

    /// The suggestions without the pairs of `ignored`, in their one order.
    fn select(&self, ignored: &HashSet<(Uuid, Uuid)>) -> Vec<LinkSuggestion> {
        let kept: Vec<(usize, usize, LinkConfidence)> =
            self.pairs.iter().copied().filter(|&(l, c, _)| !ignored.contains(&(self.logins[l].item.id, self.codes[c].entry.id))).collect();
        // Each login's best level of the two by the issuer, and how many pairs it has there.
        let mut best: Vec<Option<(LinkConfidence, usize)>> = vec![None; self.logins.len()];
        for &(l, _, level) in kept.iter().filter(|p| p.2 != LinkConfidence::Low) {
            best[l] = match best[l] {
                Some((was, n)) if was == level => Some((was, n + 1)),
                Some((was, n)) if was < level => Some((was, n)),
                _ => Some((level, 1)),
            };
        }
        // The pairs by the account alone, of the logins without a better one: one shared account
        // suggests nothing.
        let low: Vec<(usize, usize)> =
            kept.iter().filter(|&&(l, _, level)| level == LinkConfidence::Low && best[l].is_none()).map(|&(l, c, _)| (l, c)).collect();
        let (mut per_login, mut per_code) = (vec![0usize; self.logins.len()], vec![0usize; self.codes.len()]);
        for &(l, c) in &low {
            per_login[l] += 1;
            per_code[c] += 1;
        }
        let mut rows: Vec<(usize, usize, LinkConfidence, bool)> = kept
            .iter()
            .filter_map(|&(l, c, level)| match best[l] {
                Some((top, n)) if top == level => Some((l, c, level, n > 1)),
                _ => None,
            })
            .collect();
        rows.extend(low.into_iter().filter(|&(l, c)| per_login[l] == 1 && per_code[c] == 1).map(|(l, c)| (l, c, LinkConfidence::Low, false)));
        rows.sort_by_cached_key(|&(l, c, level, _)| {
            let (item, entry) = (self.logins[l].item, self.codes[c].entry);
            (level, item.title.to_lowercase(), item.id, entry.issuer.to_lowercase(), entry.account.to_lowercase(), entry.id)
        });
        rows.into_iter()
            .map(|(l, c, confidence, ambiguous)| LinkSuggestion {
                item_id: self.logins[l].item.id,
                entry_id: self.codes[c].entry.id,
                confidence,
                ambiguous,
                selected_by_default: confidence != LinkConfidence::Low && !ambiguous,
            })
            .collect()
    }
}

/// Whether `part` is a run of `whole`'s words, one after another.
fn run_of(part: &[String], whole: &[String]) -> bool {
    !part.is_empty() && whole.windows(part.len()).any(|words| words == part)
}

/// The labels of `url`'s host before its public suffix, as names: `signin`, `aws` and `amazon`
/// for `signin.aws.amazon.com`, whose site is `amazon.com`. A host that is its own site without a
/// suffix (an address, `localhost`) is one label.
fn host_labels(url: &WebUrl) -> Vec<String> {
    let host = url.host();
    let address = host.starts_with('[') || host.parse::<Ipv4Addr>().is_ok();
    let before = url.site().split_once('.').and_then(|(_, suffix)| host.strip_suffix(suffix)?.strip_suffix('.'));
    match before {
        Some(before) if !address => before.split('.').map(name_key).collect(),
        _ => vec![name_key(host)],
    }
}

/// A name as names are compared: its letters and digits, in lower case.
fn name_key(text: &str) -> String {
    text.chars().filter(|c| c.is_alphanumeric()).flat_map(char::to_lowercase).collect()
}

/// A name's words: the runs of its letters and digits, in lower case. Chinese, Japanese or Korean
/// text written against other letters is a word of its own (`GitHub账号`: `github`, `账号`), as
/// those scripts put no space between the words of a mixed name.
fn tokens(text: &str) -> Vec<String> {
    let (mut words, mut word, mut wide_word) = (Vec::new(), String::new(), false);
    for c in text.chars() {
        if !c.is_alphanumeric() || (!word.is_empty() && wide(c) != wide_word) {
            if !word.is_empty() {
                words.push(std::mem::take(&mut word));
            }
            if !c.is_alphanumeric() {
                continue;
            }
        }
        wide_word = wide(c);
        word.extend(c.to_lowercase());
    }
    if !word.is_empty() {
        words.push(word);
    }
    words
}

/// How much a name says, for the rule that a word must say enough: a Chinese, Japanese or Korean
/// character counts as two letters, so that `京东` is a word and `云` or `AW` is not.
fn weight(key: &str) -> usize {
    key.chars().map(|c| if wide(c) { 2 } else { 1 }).sum()
}

/// A character of the scripts written without spaces between words: Hangul Jamo, the CJK
/// radicals, kana, Bopomofo, the CJK ideographs (with their extensions and compatibility forms)
/// and Hangul syllables. The mock backend (`mock-backend.ts`) lists the same ranges.
fn wide(c: char) -> bool {
    matches!(
        u32::from(c),
        0x1100..=0x11FF | 0x2E80..=0x2FDF | 0x3040..=0x30FF | 0x3100..=0x31BF | 0x3400..=0x4DBF | 0x4E00..=0x9FFF | 0xAC00..=0xD7AF | 0xF900..=0xFAFF | 0x20000..=0x3FFFF
    )
}

/// An account name, a user name or an email address as they are compared.
fn account_key(text: &str) -> String {
    text.trim().to_lowercase()
}

#[cfg(test)]
mod tests;
