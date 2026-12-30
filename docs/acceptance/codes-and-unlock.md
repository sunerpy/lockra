# Groups, account colours and Touch ID / Windows Hello

What is proven automatically, what was run here, and what has to be checked on real devices before
a release is announced. The design is in `docs/formats.md` (§1 the device slot's `check`, §2 the
entries' `color` and `mark`, the local part's `view`), `docs/security.md` ("At rest") and
`DESIGN.md` ("Account colours").

## Automated

| Layer    | What                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| -------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| vault    | `crates/lockra-vault`: a device slot's check is in the authenticated header (taking it out breaks the file for every key), is kept by a new master password, goes with the device slot, never reaches a backup, and a check from a newer Lockra is kept as it was and named                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| core     | `crates/lockra-core/src/tests.rs`: folded groups kept in the vault for this device only (hidden while locked, back after unlocking and a restart, in no backup and not in `settings.json`, no automatic backup for a fold); the list grouped by default; an account's colour and avatar text (two characters as people count them, cleared, kept by a backup, an unknown colour read as automatic); `tests/sync.rs`: the colour and text reach another device; the check before the remembered key (one passing check to turn it on, cancelled, failed and unavailable told apart, the master password never checked, the vault file keeps it across a restart, the master password to turn it off, a sensor gone refuses instead of skipping) |
| bridge   | `crates/lockra-bridge/tests/contract.rs`: the new commands (`view_collapse_groups`, `device_biometric_enable`, `device_biometric_disable`, `vault_unlock_device` with its reason) and views against the fixtures, every command dispatched once on a real core                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| web      | `Codes.test.tsx`: sections that fold one by one and all at once, a search through folded sections, the group view switch, no sections without groups, the pin and edit buttons, the right-click menu at the pointer and the context-menu key or Shift F10 beside the row; `EntryDialogs.test.tsx`: the colour swatches (arrow keys move the choice), the avatar text cut to two characters, the preview; `Unlock.test.tsx`, `Settings.test.tsx`: the Touch ID and Windows Hello button and switch, a cancelled check left silent; `Menu.test.tsx`: the context menu's place, edges, keys and focus; `theme.test.ts`: ten colours in four themes, each text at 4.5:1 or more on its fill                                                        |
| platform | `cargo xwin clippy -p lockra-desktop --target x86_64-pc-windows-msvc -- -D warnings` (the Windows Hello path); the shell's `biometrics.rs` in a probe crate, `cargo clippy --target aarch64-apple-darwin -- -D warnings` (the Touch ID path, `unsafe_code` forbidden there too); CI's `macos-check` builds the shell on macOS 15                                                                                                                                                                                                                                                                                                                                                                                                               |

## Run here

`make smoke-desktop`, `make site-screens` and `make showcase`, 2026-10-02, Ubuntu 24.04 x64 under
Xvfb. The desktop smoke opens a row's edit button, picks purple and types "GH"
(`screens/desktop/edit-appearance-1280-light`), puts two accounts in a group
(`codes-groups-1280-light`), folds every section (`codes-groups-folded-1280-light`) and opens a
row's menu with a right click (`codes-context-1280-light`). With the debug build's stand-in check
(`LOCKRA_DEV_BIOMETRIC=touch_id`, which always passes) it turns Touch ID on with the switch in
Settings › Security (`settings-biometric-1280-light`), locks, and opens the vault with the unlock
screen's button (`unlock-touch-id-1280-light`): the webview, the shell's commands and the core
for real, only the system's prompt stood in. With Touch ID as the default unlock (2026-10-03), the
user's own `Ctrl L` leaves the vault locked with the window in front, and a lock that is not the
user's opens again by itself through the check. The showcase shows the ten colours and two marks in
each of the four themes; the site's codes pages show the sections, the colours and the row buttons.

Problems found by looking at them, and fixed:

1. A pinned account showed its star twice, beside the name and on the pin button; the name keeps
   it only where a row has no pin button.
2. The avatar text field was narrower than the dialog's other fields, which folded its hint into
   three lines; it now takes the dialog's width like them.
3. The smoke's first check of the edit dialog read the avatar's text through WebDriver, which
   WebKitWebDriver gives as empty for an `aria-hidden` element: it reads `textContent` and the
   colour instead.
4. The Touch ID switch stood apart from "remember on this device", below a gap like a section of
   its own; it is now the next row of the same list.
5. The fingerprint icon ran together into a blot at the unlock button's 14 px; it is now two
   ridges and the core.

Found after 0.5.0 was released, and fixed:

- The goal review saw that a backup restored by merging, and an account given a new secret through
  an import, came back without its colour and avatar text (`import.rs` carried only the group and
  the pin); both keep them now
  (`a_merged_backup_and_a_replaced_secret_keep_an_accounts_colour_and_mark`).
- The two Touch ID core tests waited for the look at the sensor with a fixed number of yields, which
  a busy machine outran once; they wait for the condition itself, with a deadline (ten full runs of
  the suite in a row passed).

## Touch ID from the start, and several accounts at once (0.6.0)

Asked for on 2026-10-02: on macOS the locked screen offered only the master password, and an
account's group could only be changed one account at a time.

Why Touch ID was missing: its switch appeared only once **Remember on this device** was on, and the
unlock screen said nothing about it until both were on. The keychain (keyring 4.2's v1 mode uses the
macOS Keychain) and robius-authentication's macOS path were read and behave as expected. Now:

- Settings › Security offers **Unlock with Touch ID** (or **Unlock with Windows Hello**) wherever
  the computer has it; turning it on passes one check and turns **Remember on this device** on in
  the same write (`touch_id_turns_on_before_remember_on_this_device_and_brings_it_along`); without a
  keychain it asks for no fingerprint
  (`touch_id_without_a_keychain_asks_for_no_fingerprint_and_leaves_nothing_behind`).
- Locked, a computer with Touch ID that has not turned it on says where the switch is
  (`unlock-touch-id-offer-1280-light`); a vault that asks for Touch ID keeps its button while the
  sensor is away (a lid closed) and says why it cannot open.
- macOS no longer hides Touch ID for the rest of a run after a check found none: a check that
  passes brings it back.
- With Touch ID as the default unlock, the unlock screen still said "Enter the master password to
  unlock" above the Touch ID button (`unlock-touch-id-1280-light`): it now names both, the check
  first (`unlock.subtitleCheck`).

Several accounts: **Select** ticks rows (a click or Space), a section's box (with "some" shown in
between), **Select all** (what the search and the group menu show) or Ctrl/⌘ A; **Move to group…**
moves the ticked accounts with one `entries_set_group` command: one write, a new stamp for each
entry that changes so that sync carries it, and every account put back when the write fails
(`several_accounts_change_group_in_one_write`,
`a_group_set_on_several_accounts_reaches_the_other_devices`). A row's menu starts a selection with
that row ticked; Esc leaves. Screens: `codes-select-1280-light`, `codes-move-1280-light`.

Problems found by looking at them, and fixed:

1. The unlock screen's pointer broke 解锁 across its two lines; the lines are balanced now.
2. A counter-based (HOTP) row kept its "next code" button while selecting; it steps aside with the
   other buttons.

## Reordering, the group picker and the fingerprint on the phone (0.8.6)

Asked for on 2026-10-10: groups and accounts reordered by dragging, on the desktop and the phone;
a group picker of Lockra's own instead of the webview's `<datalist>`, a dark native box on
WebKitGTK and WebView2 (on the phone, a sheet from the bottom); and the phone taking the
fingerprint instead of the master password.

- **The order** is this device's own, in the vault's local `view` (`entry_order`, `group_order`;
  `docs/formats.md` §2): never synced, in no backup, not in `settings.json`. Dragging the accounts
  turns the code order to **Manual**; pinned accounts stay first and **No group** last, and
  accounts never dragged follow, oldest first
  (`a_dragged_order_is_kept_for_this_device_and_makes_the_code_order_manual`, `entries.test.ts`).
  **Reorder** shows a handle on every row and group heading (@dnd-kit; a drag starts after 4 px,
  so a tap stays a tap); ArrowUp and ArrowDown on a handle move one place and keep the focus
  (`Sortable.test.tsx`, `ReorderList.test.tsx`, `Codes.test.tsx` "Codes · reordering", the
  phone's `accounts.test.tsx`).
- **The group picker** (`GroupCombobox`: editing, adding by hand, **Move to group…**) lists the
  groups in use, **No group**, and **New group “…”** for a name typed; arrows, Enter and Esc work
  as in a list, and Esc closes the list before the dialog (`GroupCombobox.test.tsx`, inside the
  real `Dialog`). The phone's field opens a sheet with a history entry of its own, so the back
  gesture closes the sheet and not the page (`accounts.test.tsx`).
- **The fingerprint** shows a secret and starts an export in place of the password
  (`the_biometric_check_that_unlocks_the_vault_shows_a_secret_and_starts_an_export`); the phone's
  pages ask by themselves where it is the default unlock and say nothing after a cancel
  (`accounts.test.tsx`, `export.test.tsx`; sync in `docs/acceptance/sync.md`).

Run here: `make smoke-desktop`, 2026-10-10. It opens the edit dialog's group list
(`screens/desktop/edit-group-1280-light`: **No group** and **Home**, checked), presses Esc twice
(the list closes, then the dialog), and in **Reorder** moves an account a place from the keyboard
and another by X's own pointer (pressed, moved down in steps, let go): each order reaches the core,
and the sort reads **Manual** (`codes-reorder-1280-light`). Found by it and fixed: Esc in an open
group list closed the dialog as well. The dialog listens on `document` in the capture phase,
before the field hears the key, and the unit test had stood in for the dialog with a listener of
its own; the list now takes Esc on `window` first, as `Popover` does, and the test runs inside the
real dialog. The pointer's drag first passed one run in two: ten moves and the release within a
few milliseconds dropped before the list knew what the row was over. The smoke now waits for the
drag to start and for another row to make room before it lets go, as a hand does.

To check on real devices: drag with a mouse on Windows and macOS, and with a finger on the phone
(a tap on a handle stays a tap; the page does not scroll while a row moves); the group list's
look in WebView2 and WKWebView; the phone's group sheet closed by the back gesture.

## 未分组 in the order, the pinned group and flat filters (0.8.9)

Asked for on 2026-10-11: 「使未分组能够进行拖拽排序；支持用户自定义置顶分组，例如将收藏分组置顶，APP
显示相应内容；当显示收藏分组时，不再显示上方的小箭头分组；在桌面端、手机端适配」. The owner's answers:
the pinned group does both (its section first in 全部, and the chip the codes page opens on, first
among the chips), every filter but 全部 is a flat list, and 0.8.9 is released after acceptance.

- **未分组 moves like a group**: `order_groups` keeps "" in the order
  (`a_dragged_order_is_kept_for_this_device_and_makes_the_code_order_manual`), `groupSections`
  places it where it was dragged and still last when it never was (`entries.test.ts`), and
  `ReorderList` gives it a handle (`ReorderList.test.tsx`, `Codes.test.tsx`, the phone's
  `codes.test.tsx`).
- **The pinned group** is this device's, in the vault's local `view` (`pinned_group`,
  `docs/formats.md` §2): never synced, in no backup, not in `settings.json`; a group no account has
  pins nothing, and a later version's kind of pin reads as none without losing the folds and the
  order beside it (`a_pinned_group_is_kept_for_this_device_only`,
  `the_pinned_group_is_kept_and_one_of_a_later_kind_reads_as_none`; the IPC fixtures). It is set
  in Settings › 通用 (`PinnedGroupSelect.test.tsx`, `Settings.test.tsx`, the phone's
  `codes.test.tsx`) or, on the desktop, from the ⋯ menu for the filter shown, which also unpins.
  Its chip comes first (a pin on a group, 收藏 keeps its star) and the page opens on it, and turns
  to a group as it is pinned, not as it is unpinned (`entryFilters` in `entries.test.ts`,
  `Codes.test.tsx` "Codes · filters and the pinned group"). In 全部 its section heads the list;
  with 收藏 pinned the pinned accounts leave their groups for a 收藏 section at the top that does
  not fold, and 全部折叠 leaves it open. While reordering the pinned section stays first, and its
  group keeps the first place in the order handed on, so it stays there once unpinned.
- **Flat filters**: 收藏, a group or 未分组 shows its accounts without the sections' headings
  (`Codes.test.tsx`, `codes.test.tsx`).

Run here, 2026-10-11: the desktop and phone development builds in Chrome (1280 × 800, 390 × 844)
with the in-memory core: 收藏 pinned from the ⋯ menu on the desktop (the chip first, the 收藏 section
at the top of 全部, GitHub out of 工作), and 工作 pinned in the phone's Settings (the screen back on
「工作 3」, flat, its chip first with the pin); `make check`; `make smoke-desktop`, which now pins 未分组
from the ⋯ menu in the real app (its chip first, its section first in 全部:
`screens/desktop/codes-pinned-1280-light`) and unpins it.

To check on real devices: the pin from the phone's Settings on Android (the touch list of the
select), and the 收藏 section's drag of an account on a phone.

## Scan reasons, sharing one account and the next code (0.20.0)

Asked for on 2026-12-29: a Microsoft work account's setup QR code added nothing and Lockra did not
say why; one account's code should go to someone else as an otpauth QR code. On 2026-12-30: a timed
account's menu should copy its next code. Released in 0.20.0 (2026-12-30). Covered by unit and
component tests only; no smoke run exercises them yet.

- **The next code**: a timed account's menu (right click, ⋯, the phone's account page) copies
  the code of the time step after the current one, cleared like a code; a counter's offers none
  (`the_next_code_of_a_timed_account_is_copied_and_cleared`, `Codes.test.tsx`, `accounts.test.tsx`).
- **Sharing one account**: its otpauth link is copied (by Rust, cleared like a code) and its QR code
  saved as a PNG only within two minutes of the proof that shows its secret, the image only after
  the switch that says it is not encrypted (`a_revealed_accounts_link_is_copied_and_cleared`,
  `a_revealed_accounts_qr_code_is_saved_as_a_private_png`, `EntryDialogs.test.tsx`,
  `accounts.test.tsx`).
- **A QR code without an account** says why: none in the image, not an account, a setup code only
  Microsoft Authenticator reads, or an account Lockra does not support
  (`a_code_without_an_account_says_why`, `a_scan_adds_one_account_or_nothing`,
  `an_older_extension_hears_no_account_for_every_reason`).

## Verified on real devices

- **Touch ID**, by the owner on a Mac with 0.6.0 (2026-10-03): with 0.5.1 the locked screen showed
  only the master password (the switch sat behind **Remember on this device**); with 0.6.0, Touch
  ID turned on in Settings › Security and unlocked the vault.

## Not verified here

The rest of Touch ID on a real Mac (the prompt's words, the lockout after failures, a lid closed on
an external keyboard without Touch ID); Windows Hello on a real PC (its dialog in front of Lockra,
fingerprint, face and PIN); emoji avatar text with each system's fonts. The manual checks are in
`docs/release.md` ("Manual checks on real devices"); the owner decided on 2026-10-02 to make them
on real devices with the released builds rather than hold the changes for them.

Known and accepted (the owner's decision, 2026-10-02): on Windows, robius-authentication looks at
Windows Hello again just before its prompt and asks for the signed-in account's Windows password
when Hello has become unavailable since Lockra's own look an instant earlier (`docs/security.md`).
Avoiding that prompt altogether would take Windows' window-owned interop call, which is `unsafe` in
Rust, or a patched copy of the dependency; neither was wanted.
