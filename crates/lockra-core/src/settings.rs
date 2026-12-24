//! `settings.json`: appearance, security timers, sorting and the automatic backup. Plain JSON in
//! the config directory; it holds no secret. Every field has a default and a value that fails to
//! parse falls back to it, so a hand-edited or older file never stops the app from starting.

use std::fs;
use std::path::{Path, PathBuf};

use lockra_autofill::GeneratorOptions;
use serde::{Deserialize, Serialize};

/// The palettes of the design system (DESIGN.md). Following the system's scheme switches within a
/// pair: light ↔ dark (warm and graphite follow it there too), glass ↔ glass night, paper ↔ paper
/// night. New installs start on glass from 0.9.1, on light before
/// ([`SettingsStore::load_at_start`]).
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum ThemeId {
    /// 明亮 · 白瓷.
    Light,
    /// 暗黑 · 夜灯.
    Dark,
    /// 暖纸 · 手稿.
    Warm,
    /// 石墨 · 仪表.
    Graphite,
    /// 澄空: frosted surfaces over an aurora.
    #[default]
    Glass,
    /// 澄空 · 夜.
    GlassNight,
    /// 墨白: ink on paper.
    Paper,
    /// 墨白 · 夜.
    PaperNight,
}

/// How the code list is laid out: rows, or a grid of cards with the code large.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum CodesView {
    /// One row per account.
    #[default]
    List,
    /// A grid of cards.
    Grid,
}

/// The accent choices of Settings › Appearance; `default` keeps the theme's own accent.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum AccentId {
    /// The theme's own accent.
    #[default]
    Default,
    /// Blue.
    Blue,
    /// Green.
    Green,
    /// Yellow.
    Yellow,
    /// Pink.
    Pink,
    /// Orange.
    Orange,
    /// Purple.
    Purple,
    /// The theme's ink colour.
    Ink,
}

/// Row height and padding.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Density {
    /// 32 px rows.
    #[default]
    Default,
    /// 28 px rows.
    Compact,
}

/// The interface language.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum LocaleSetting {
    /// Chinese when the webview's language is Chinese, English otherwise.
    #[default]
    System,
    /// 简体中文.
    ZhCn,
    /// English.
    En,
}

/// The order of the code list; favourites always come first.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum SortOrder {
    /// Issuer, then account, case-insensitive.
    #[default]
    Name,
    /// Newest first.
    Added,
    /// Most recently copied first.
    Recent,
    /// The order the accounts were dragged into on this device (kept in the vault); accounts never
    /// dragged come after, oldest first.
    Manual,
}

/// The order of the password list; favourites always come first.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum ItemSort {
    /// Title, then user name, case-insensitive.
    #[default]
    Name,
    /// Most recently copied or filled first.
    Recent,
    /// Most recently changed first.
    Modified,
    /// Newest first.
    Added,
}

/// The height of the password list's rows.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum ItemRows {
    /// Two lines: the title over the account, the avatar 40 px.
    #[default]
    Standard,
    /// One line of about 40 px, for long lists.
    Compact,
}

/// Where automatic backups go and how many are kept.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(default)]
pub struct AutoBackup {
    /// On or off.
    pub enabled: bool,
    /// The folder; may sit inside a cloud-synced directory. A string, not a path: the webview
    /// shows it, and a folder whose name is not valid Unicode is refused when it is chosen.
    pub dir: Option<String>,
    /// How many automatic backups to keep, 1 to 100.
    pub keep: u32,
}

impl Default for AutoBackup {
    fn default() -> Self {
        Self { enabled: false, dir: None, keep: 10 }
    }
}

/// How the lock screen unlocks first where Touch ID, Windows Hello or a fingerprint unlocks the vault
/// (Settings › Security): the system's check asks by itself when Lockra starts, when it locks by
/// itself while in front, and when it comes back to the front while locked; or the master password
/// is typed, and the check waits for its button.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum DefaultUnlock {
    /// The system's check first.
    #[default]
    Biometric,
    /// The master password first.
    Password,
}

/// Every user setting.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(default)]
pub struct Settings {
    /// Palette.
    pub theme: ThemeId,
    /// Follow the system's light / dark preference, within the theme's pair.
    pub follow_system_theme: bool,
    /// Accent colour.
    pub accent: AccentId,
    /// Row density.
    pub density: Density,
    /// Base font size, 12 to 18 px.
    pub font_size_px: u8,
    /// Turn animations and transitions off.
    pub reduce_motion: bool,
    /// Interface language.
    pub locale: LocaleSetting,
    /// Lock after this many idle minutes; 0 never locks by itself.
    pub auto_lock_minutes: u32,
    /// Clear a copied code after this many seconds, if it is still on the clipboard; 0 never.
    pub clipboard_clear_seconds: u32,
    /// Show codes as dots until hovered or focused.
    pub hide_codes: bool,
    /// Code list order.
    pub sort: SortOrder,
    /// Show the code list in sections, one per group, each of which folds.
    pub group_codes: bool,
    /// Rows or cards, whatever the theme.
    pub codes_view: CodesView,
    /// Automatic backups.
    pub auto_backup: AutoBackup,
    /// Update automatically: 10 seconds after start look for a newer release and download it in the
    /// background; it installs when the user restarts Lockra for it, or at the next start. Off:
    /// Lockra goes online only when the user checks. 0.2.0's `auto_check_updates` only checked, so
    /// it is not read: automatic downloads need this switch turned on.
    pub auto_update: bool,
    /// How the lock screen unlocks first where the system's check is turned on.
    pub default_unlock: DefaultUnlock,
    /// Offer the system's check once the vault is unlocked with the master password, while it is
    /// off on this device (the phone's fingerprint). 「暂不」, or the switch turned off when the
    /// vault was made, turns the offer off; the check stays in Settings › Security.
    pub biometric_offer: bool,
    /// What the password generator makes unless told otherwise: the last options chosen.
    pub generator: GeneratorOptions,
    /// The order of the password list.
    pub item_sort: ItemSort,
    /// The password list's row height, on this device.
    pub item_rows: ItemRows,
    /// The browser extension's integration is on: Lockra listens for the extensions and keeps
    /// their native-messaging manifests. Only the shell changes it (`Core::browser_set_enabled`),
    /// after writing or removing the manifests; the webview's settings leave it as it is. What the
    /// extensions may do is in the vault (`Local.browser`), not here.
    pub browser_integration: bool,
    /// Closing the window leaves Lockra running in the tray (the browser extension and the quick
    /// search need it running); off, closing the window quits, as before.
    pub run_in_background: bool,
    /// The global shortcut that brings the quick search up from anywhere, as an accelerator
    /// (`CommandOrControl+Shift+Space`); none, the default, registers nothing. The desktop shell
    /// registers it where password management is offered and reports whether it could
    /// (`UiState.quick_access`).
    pub quick_access_shortcut: Option<String>,
}

/// Font size bounds of Settings › Appearance.
pub const FONT_SIZE_MIN: u8 = 12;
/// Font size bounds of Settings › Appearance.
pub const FONT_SIZE_MAX: u8 = 18;
/// The auto-lock choices offered in Settings › Security, in minutes (0 = never).
pub const AUTO_LOCK_CHOICES: [u32; 8] = [0, 1, 2, 5, 10, 15, 30, 60];
/// The clipboard choices offered in Settings › Security, in seconds (0 = never).
pub const CLIPBOARD_CHOICES: [u32; 6] = [0, 10, 20, 30, 60, 90];
/// Bounds of the automatic backup count.
pub const KEEP_MAX: u32 = 100;

impl Default for Settings {
    fn default() -> Self {
        Self {
            theme: ThemeId::default(),
            follow_system_theme: true,
            accent: AccentId::default(),
            density: Density::default(),
            font_size_px: 14,
            reduce_motion: false,
            locale: LocaleSetting::default(),
            auto_lock_minutes: 5,
            clipboard_clear_seconds: 30,
            hide_codes: false,
            sort: SortOrder::default(),
            group_codes: true,
            codes_view: CodesView::default(),
            auto_backup: AutoBackup::default(),
            auto_update: false,
            default_unlock: DefaultUnlock::default(),
            biometric_offer: true,
            generator: GeneratorOptions::default(),
            item_sort: ItemSort::default(),
            item_rows: ItemRows::default(),
            browser_integration: false,
            run_in_background: false,
            quick_access_shortcut: None,
        }
    }
}

impl Settings {
    /// The settings with every number pulled into its allowed range.
    pub fn normalized(mut self) -> Self {
        self.font_size_px = self.font_size_px.clamp(FONT_SIZE_MIN, FONT_SIZE_MAX);
        if !AUTO_LOCK_CHOICES.contains(&self.auto_lock_minutes) {
            self.auto_lock_minutes = Settings::default().auto_lock_minutes;
        }
        if !CLIPBOARD_CHOICES.contains(&self.clipboard_clear_seconds) {
            self.clipboard_clear_seconds = Settings::default().clipboard_clear_seconds;
        }
        self.auto_backup.keep = self.auto_backup.keep.clamp(1, KEEP_MAX);
        if self.auto_backup.dir.as_ref().is_some_and(|d| d.trim().is_empty()) {
            self.auto_backup.dir = None;
        }
        self.quick_access_shortcut = self.quick_access_shortcut.map(|s| s.trim().to_owned()).filter(|s| !s.is_empty());
        self
    }
}

/// The version `settings.json` is written at: 2 from 0.3.2, since `auto_update` means downloading.
/// A file without it (0.2.0 to 0.3.1) cannot say the user agreed to that: its `auto_update` is read
/// as off, until the switch is turned on again.
pub const SETTINGS_SCHEMA: u64 = 2;

/// Loads and saves `settings.json`.
#[derive(Debug, Clone)]
pub struct SettingsStore {
    path: PathBuf,
}

impl SettingsStore {
    /// The store for `config_dir/settings.json`.
    pub fn new(config_dir: &Path) -> Self {
        Self { path: config_dir.join("settings.json") }
    }

    /// The saved settings; defaults when the file is missing or unreadable. A file from before
    /// [`SETTINGS_SCHEMA`] has automatic updates off.
    pub fn load(&self) -> Settings {
        let Ok(bytes) = fs::read(&self.path) else { return Settings::default() };
        match serde_json::from_slice::<serde_json::Value>(&bytes) {
            Ok(value) => {
                let schema = value.get("schema").and_then(serde_json::Value::as_u64).unwrap_or(0);
                let mut settings = lenient(value).normalized();
                if schema < SETTINGS_SCHEMA && settings.auto_update {
                    tracing::info!("automatic updates were saved before 0.3.2 (possibly carried over from 0.2.0's checks): off until turned on again");
                    settings.auto_update = false;
                }
                settings
            }
            Err(error) => {
                tracing::warn!(%error, "settings.json is not JSON; using defaults");
                Settings::default()
            }
        }
    }

    /// The settings Lockra starts with. Without `settings.json`, this is the first start here, or a
    /// start after versions that never saved a setting: the settings are written then, so that a
    /// default changed later does not change them. A vault already here means such an install from
    /// before 0.9.1, whose default theme was light, and it keeps light.
    pub fn load_at_start(&self, vault_exists: bool) -> Settings {
        if self.path.exists() {
            return self.load();
        }
        let theme = if vault_exists { ThemeId::Light } else { ThemeId::default() };
        let settings = Settings { theme, ..Settings::default() };
        if let Err(error) = self.save(&settings) {
            tracing::warn!(%error, "settings.json could not be written; the settings hold for this run");
        }
        settings
    }

    /// Write the settings (atomically, like the vault), with [`SETTINGS_SCHEMA`] first.
    pub fn save(&self, settings: &Settings) -> std::io::Result<()> {
        if let Some(dir) = self.path.parent() {
            fs::create_dir_all(dir)?;
        }
        #[derive(Serialize)]
        struct File<'a> {
            schema: u64,
            #[serde(flatten)]
            settings: &'a Settings,
        }
        let bytes = serde_json::to_vec_pretty(&File { schema: SETTINGS_SCHEMA, settings }).map_err(std::io::Error::other)?;
        lockra_vault::write_atomic(&self.path, &bytes)
    }
}

/// Settings from a JSON object field by field: a field that does not parse keeps its default
/// instead of discarding the whole file.
fn lenient(value: serde_json::Value) -> Settings {
    let defaults = serde_json::to_value(Settings::default()).unwrap_or_default();
    let (Some(defaults), Some(given)) = (defaults.as_object(), value.as_object()) else { return Settings::default() };
    let mut merged = defaults.clone();
    for (key, default) in defaults {
        if let Some(candidate) = given.get(key) {
            let mut trial = merged.clone();
            trial.insert(key.clone(), candidate.clone());
            if serde_json::from_value::<Settings>(serde_json::Value::Object(trial.clone())).is_ok() {
                merged = trial;
            } else {
                merged.insert(key.clone(), default.clone());
            }
        }
    }
    serde_json::from_value(serde_json::Value::Object(merged)).unwrap_or_default()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn missing_file_gives_defaults() {
        let dir = tempfile::tempdir().unwrap();
        assert_eq!(SettingsStore::new(dir.path()).load(), Settings::default());
    }

    #[test]
    fn a_first_start_writes_the_defaults_and_an_install_from_before_0_9_1_keeps_light() {
        let defaults = Settings::default();
        assert_eq!((defaults.theme, defaults.follow_system_theme), (ThemeId::Glass, true));
        // A first start: the defaults, written at once and read back as written from then on.
        let dir = tempfile::tempdir().unwrap();
        let store = SettingsStore::new(&dir.path().join("nested"));
        assert_eq!(store.load_at_start(false), defaults);
        assert_eq!(store.load(), defaults);
        assert_eq!(store.load_at_start(true), defaults, "a vault made since does not make it older");
        // A vault and no file: an install from before 0.9.1 that never saved a setting. It keeps
        // 明亮, its default then.
        let older = tempfile::tempdir().unwrap();
        let store = SettingsStore::new(older.path());
        let kept = store.load_at_start(true);
        assert_eq!(kept, Settings { theme: ThemeId::Light, ..Settings::default() });
        assert_eq!(store.load(), kept);
        // A file already there is read as it is.
        store.save(&Settings { theme: ThemeId::Paper, ..Settings::default() }).unwrap();
        assert_eq!(store.load_at_start(true).theme, ThemeId::Paper);
        // A config directory that cannot be written: the same choice, for this run.
        let blocked = tempfile::tempdir().unwrap();
        let not_a_dir = blocked.path().join("file");
        fs::write(&not_a_dir, b"").unwrap();
        assert_eq!(SettingsStore::new(&not_a_dir).load_at_start(true).theme, ThemeId::Light);
        assert_eq!(SettingsStore::new(&not_a_dir).load_at_start(false), defaults);
    }

    #[test]
    fn save_then_load_round_trips() {
        let dir = tempfile::tempdir().unwrap();
        let store = SettingsStore::new(&dir.path().join("nested"));
        let settings = Settings {
            theme: ThemeId::Graphite,
            accent: AccentId::Purple,
            auto_lock_minutes: 15,
            auto_backup: AutoBackup { enabled: true, dir: Some("/backups".into()), keep: 3 },
            ..Settings::default()
        };
        store.save(&settings).unwrap();
        assert_eq!(store.load(), settings);
    }

    #[test]
    fn the_biometric_check_unlocks_by_default_until_the_master_password_is_chosen() {
        assert_eq!(Settings::default().default_unlock, DefaultUnlock::Biometric);
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("settings.json");
        let load = || SettingsStore::new(dir.path()).load().default_unlock;
        // A file from before the choice: the check comes first wherever it is turned on.
        fs::write(&path, r#"{"schema":2,"theme":"dark"}"#).unwrap();
        assert_eq!(load(), DefaultUnlock::Biometric);
        fs::write(&path, r#"{"schema":2,"default_unlock":"password"}"#).unwrap();
        assert_eq!(load(), DefaultUnlock::Password);
        fs::write(&path, r#"{"schema":2,"default_unlock":"face"}"#).unwrap();
        assert_eq!(load(), DefaultUnlock::Biometric);
        let store = SettingsStore::new(dir.path());
        store.save(&Settings { default_unlock: DefaultUnlock::Password, ..Settings::default() }).unwrap();
        assert!(fs::read_to_string(&path).unwrap().contains(r#""default_unlock": "password""#));
    }

    #[test]
    fn the_fingerprint_is_offered_until_declined() {
        assert!(Settings::default().biometric_offer);
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("settings.json");
        let load = || SettingsStore::new(dir.path()).load().biometric_offer;
        // A file from before the offer: it is made once.
        fs::write(&path, r#"{"schema":2,"default_unlock":"password"}"#).unwrap();
        assert!(load());
        let store = SettingsStore::new(dir.path());
        store.save(&Settings { biometric_offer: false, ..Settings::default() }).unwrap();
        assert!(!load());
        assert!(fs::read_to_string(&path).unwrap().contains(r#""biometric_offer": false"#));
    }

    #[test]
    fn the_quick_search_shortcut_is_off_until_chosen_and_kept_as_written() {
        assert_eq!(Settings::default().quick_access_shortcut, None);
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("settings.json");
        let store = SettingsStore::new(dir.path());
        // A file from before the setting: no shortcut.
        fs::write(&path, r#"{"schema":2,"theme":"dark"}"#).unwrap();
        assert_eq!(store.load().quick_access_shortcut, None);
        store.save(&Settings { quick_access_shortcut: Some("CommandOrControl+Shift+Space".into()), ..Settings::default() }).unwrap();
        assert!(fs::read_to_string(&path).unwrap().contains(r#""quick_access_shortcut": "CommandOrControl+Shift+Space""#));
        assert_eq!(store.load().quick_access_shortcut.as_deref(), Some("CommandOrControl+Shift+Space"));
        // Blank is none; a value that is not text keeps the default, and the rest of the file stays.
        fs::write(&path, r#"{"schema":2,"quick_access_shortcut":"   "}"#).unwrap();
        assert_eq!(store.load().quick_access_shortcut, None);
        fs::write(&path, r#"{"schema":2,"quick_access_shortcut":42,"theme":"dark"}"#).unwrap();
        let loaded = store.load();
        assert_eq!((loaded.quick_access_shortcut, loaded.theme), (None, ThemeId::Dark));
        let padded = Settings { quick_access_shortcut: Some(" Alt+K ".into()), ..Settings::default() }.normalized();
        assert_eq!(padded.quick_access_shortcut.as_deref(), Some("Alt+K"));
    }

    #[test]
    fn a_bad_field_keeps_its_default_and_the_rest_survives() {
        let dir = tempfile::tempdir().unwrap();
        fs::write(dir.path().join("settings.json"), r#"{"theme":"dark","accent":"neon","font_size_px":99,"auto_lock_minutes":7,"future":1}"#).unwrap();
        let loaded = SettingsStore::new(dir.path()).load();
        assert_eq!(loaded.theme, ThemeId::Dark);
        assert_eq!(loaded.accent, AccentId::Default);
        assert_eq!(loaded.font_size_px, FONT_SIZE_MAX);
        assert_eq!(loaded.auto_lock_minutes, 5);
        fs::write(dir.path().join("settings.json"), b"not json").unwrap();
        assert_eq!(SettingsStore::new(dir.path()).load(), Settings::default());
    }

    #[test]
    fn normalization_clamps_and_cleans() {
        let s = Settings {
            font_size_px: 3,
            clipboard_clear_seconds: 45,
            auto_backup: AutoBackup { enabled: true, dir: Some("  ".into()), keep: 0 },
            ..Settings::default()
        }
        .normalized();
        assert_eq!((s.font_size_px, s.clipboard_clear_seconds, s.auto_backup.keep, s.auto_backup.dir), (FONT_SIZE_MIN, 30, 1, None));
    }

    #[test]
    fn the_glass_and_paper_themes_and_the_card_view_are_kept_and_an_unknown_one_falls_back() {
        assert_eq!(Settings::default().codes_view, CodesView::List);
        let json = serde_json::to_value(Settings::default()).unwrap();
        assert_eq!(json["codes_view"], "list");
        for (theme, name) in [(ThemeId::Glass, "glass"), (ThemeId::GlassNight, "glass_night"), (ThemeId::Paper, "paper"), (ThemeId::PaperNight, "paper_night")]
        {
            assert_eq!(serde_json::to_value(theme).unwrap(), name);
        }
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("settings.json");
        let store = SettingsStore::new(dir.path());
        fs::write(&path, r#"{"schema":2,"theme":"glass_night","codes_view":"grid"}"#).unwrap();
        let loaded = store.load();
        assert_eq!((loaded.theme, loaded.codes_view), (ThemeId::GlassNight, CodesView::Grid));
        store.save(&Settings { theme: ThemeId::Paper, codes_view: CodesView::Grid, ..Settings::default() }).unwrap();
        let written = fs::read_to_string(&path).unwrap();
        assert!(written.contains(r#""theme": "paper""#) && written.contains(r#""codes_view": "grid""#), "{written}");
        // A theme or a view this build does not know (a newer Lockra's) keeps the default, and the
        // rest of the file survives: an older Lockra reads 0.8.7's themes the same way.
        fs::write(&path, r#"{"schema":2,"theme":"aurora","codes_view":"masonry","accent":"green"}"#).unwrap();
        let loaded = store.load();
        assert_eq!((loaded.theme, loaded.codes_view, loaded.accent), (ThemeId::Glass, CodesView::List, AccentId::Green));
    }

    #[test]
    fn the_password_rows_are_standard_until_compact_is_chosen_and_an_unknown_height_falls_back() {
        assert_eq!(Settings::default().item_rows, ItemRows::Standard);
        let json = serde_json::to_value(Settings::default()).unwrap();
        assert_eq!(json["item_rows"], "standard");
        assert_eq!(serde_json::to_value(ItemRows::Compact).unwrap(), "compact");
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("settings.json");
        let store = SettingsStore::new(dir.path());
        // A file from before the setting: standard rows.
        fs::write(&path, r#"{"schema":2,"theme":"dark"}"#).unwrap();
        assert_eq!(store.load().item_rows, ItemRows::Standard);
        // Compact, written and read back as written.
        store.save(&Settings { item_rows: ItemRows::Compact, ..Settings::default() }).unwrap();
        assert!(fs::read_to_string(&path).unwrap().contains(r#""item_rows": "compact""#));
        assert_eq!(store.load().item_rows, ItemRows::Compact);
        // A height this build does not know (a newer Lockra's) is standard, and the rest of the file
        // survives.
        fs::write(&path, r#"{"schema":2,"item_rows":"spacious","codes_view":"grid"}"#).unwrap();
        let loaded = store.load();
        assert_eq!((loaded.item_rows, loaded.codes_view), (ItemRows::Standard, CodesView::Grid));
    }

    #[test]
    fn wire_names_are_stable() {
        let json = serde_json::to_value(Settings::default()).unwrap();
        assert_eq!(json["theme"], "glass");
        assert_eq!(serde_json::to_value(ThemeId::Light).unwrap(), "light");
        assert_eq!(json["locale"], "system");
        assert_eq!(serde_json::to_value(LocaleSetting::ZhCn).unwrap(), "zh-cn");
        assert_eq!(json["auto_backup"]["keep"], 10);
        assert_eq!(json["auto_update"], false);
        assert!(json.get("auto_check_updates").is_none(), "written under its new name only");
    }

    #[test]
    fn automatic_updates_stay_off_until_turned_on() {
        let dir = tempfile::tempdir().unwrap();
        // A settings file from before the setting existed.
        fs::write(dir.path().join("settings.json"), r#"{"theme":"dark","auto_lock_minutes":15}"#).unwrap();
        let store = SettingsStore::new(dir.path());
        assert!(!store.load().auto_update);
        store.save(&Settings { auto_update: true, ..Settings::default() }).unwrap();
        assert!(store.load().auto_update);
        // 0.2.0's `auto_check_updates` only ever checked: its yes is not a yes to downloading
        // and installing, so it is not carried over.
        fs::write(dir.path().join("settings.json"), r#"{"auto_check_updates":true}"#).unwrap();
        assert!(!store.load().auto_update);
    }

    #[test]
    fn automatic_updates_saved_before_0_3_2_are_off_until_turned_on_again() {
        let dir = tempfile::tempdir().unwrap();
        let store = SettingsStore::new(dir.path());
        // 0.3.0 carried 0.2.0's check-only switch over and saved it under the new name, without a
        // schema: such a file cannot say the user agreed to downloads.
        fs::write(dir.path().join("settings.json"), r#"{"theme":"dark","auto_update":true}"#).unwrap();
        let loaded = store.load();
        assert!(!loaded.auto_update);
        assert_eq!(loaded.theme, ThemeId::Dark, "everything else is read as it was");
        // Turned on again, the file says so with its schema, and it stays on.
        store.save(&Settings { auto_update: true, ..loaded }).unwrap();
        let written: serde_json::Value = serde_json::from_slice(&fs::read(dir.path().join("settings.json")).unwrap()).unwrap();
        assert_eq!(written["schema"], SETTINGS_SCHEMA);
        assert!(store.load().auto_update);
        // A schema from before the change counts as none.
        fs::write(dir.path().join("settings.json"), r#"{"schema":1,"auto_update":true}"#).unwrap();
        assert!(!store.load().auto_update);
    }
}
