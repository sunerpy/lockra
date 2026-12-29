//! The application core of Lockra: the session state machine (no vault, locked, unlocked), the
//! entries, import, export, backup, restore, settings, the in-app update and multi-device sync,
//! behind ports for everything the platform provides (keychain, clipboard, clock, the code
//! stream, the updater, the sync storage).
//! The Tauri shell only wires the real ports in and forwards commands and events; the logic is
//! tested here with the fakes.

#![cfg_attr(test, allow(clippy::unwrap_used, clippy::expect_used))]

mod backup;
mod browser;
mod entry;
mod error;
mod export;
mod import;
mod item;
mod lenient;
mod links;
mod logins;
pub mod ports;
mod session;
pub mod settings;
mod sync;
pub mod ui;
mod update;

#[cfg(any(test, feature = "fakes"))]
pub mod fakes;

#[cfg(test)]
mod tests;

pub use backup::{AUTO_PREFIX, BACKUP_EXTENSION, is_auto_name};
pub use browser::{
    ActivityEvent, ActivityView, BrowserPolicy, BrowserView, CONFIRM_TTL, ClientInfo, ConfirmAction, ConfirmReason, ConfirmView, CopyGeneratedRequest,
    CopyRequest, DeleteRequest, FILLS_PER_MINUTE, FillAnswer, FillField, FillRequest, FrameFacts, FrameRule, GenerateAnswer, GenerateRequest, GenerateSave,
    ItemSummary, LinkCodeRequest, LinkOffer, LinkScannedRequest, MAX_PENDING_PAIRS, MAX_SCAN_BYTES, MAX_SCAN_SIDE, MAX_URL_CHARS, OtpAnswer, OtpRequest,
    PAIR_TTL, PairRequestView, PairedView, QUERIES_PER_MINUTE, QueryAnswer, QueryPurpose, QueryRequest, Refusal, SCAN_FOLLOW_UP, SITES_PER_TEN_MINUTES,
    SaveAction, SaveAdvice, SaveRequest, ScanRequest, ScannedAnswer, ScannedCodeRequest, SearchRequest, SessionId, SiteMatchingRequest, SiteRuleRequest,
    StatusAnswer, Trigger, UpdateRequest,
};
pub use entry::{AccountColor, Entry, EntryDraft, EntryPatch, EntryView, ExportCompat, Local, MARK_CHARS, PinnedGroup, VAULT_DATA_FORMAT, VaultData};
pub use error::{CoreError, CoreResult, ErrorCode};
pub use export::items::{ItemsFile, ItemsFormat};
pub use export::{EXPORT_IDLE, QrImage};
pub use import::{Choice, LoginOutcome, Outcome};
pub use item::{
    AutofillPrefs, Field, ItemKind, MAX_FIELDS, MAX_HISTORY, MAX_NOTES_BYTES, MAX_URLS, Matching, PastValue, Protection, Purpose, SiteRule, SiteRuleKind, Tri,
    UrlRule, VaultItem,
};
pub use lenient::Lenient;
pub use links::{LinkConfidence, LinkOutcome, LinkPair, LinkSuggestion, LinkSuggestions, MAX_IGNORED_LINKS, MAX_LINK_PAIRS};
pub use lockra_autofill::{GeneratorOptions, MatchLevel, PassphraseOptions, PasswordOptions};
pub use lockra_sync::StorageConfig;
pub use lockra_vault::KdfCost;
pub use logins::{
    AutofillChoice, ConflictView, CopyPart, FieldChange, FieldView, GeneratedPastView, GeneratedView, ItemDraft, ItemPatch, ItemRevealed, ItemView,
    MAX_RULE_DOMAINS, MAX_TAGS, MAX_VALUE_BYTES, PastView, RevealParts, RevealedField, ScoreView, SecretChange, Settle, SiteRuleView, UrlDraft, UrlView,
};
pub use session::{
    AUTO_BACKUP_DEBOUNCE, Core, CoreConfig, FREE_ATTEMPTS, MAX_IMPORT_BYTES, MIN_PASSWORD_CHARS, PickedFile, Ports, REVEAL_WINDOW, RestoreMode, VAULT_FILE,
};
pub use session::{GENERATOR_HISTORY_DAYS, GENERATOR_HISTORY_MAX};
pub use sync::{
    MAX_DEVICE_NAME_CHARS, RELAY_SNAPSHOT_LIMIT, SYNC_DEBOUNCE, SYNC_FOCUS_MIN, SYNC_FOLDER_SETTLE, SYNC_INTERVAL, SYNC_INTERVAL_FOLDER,
    SYNC_INTERVAL_FOLDER_FOREGROUND, SYNC_INTERVAL_FOREGROUND,
};
pub use update::{AUTO_CHECK_INTERVAL, MARKER_FILE as UPDATE_MARKER_FILE, PROGRESS_MIN_STEP, STARTUP_CHECK_DELAY};
