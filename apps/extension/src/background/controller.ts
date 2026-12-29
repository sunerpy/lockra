// The background's work between the browser and the connection to Lockra: content scripts asking
// for the inline menu or reporting a submitted form, the inline frames and their clicks, the
// shortcut, the popup and the options page, site access. Every address it sends comes from the
// browser (frames.ts); every decision is the app's, reported in its answers; what this side keeps is
// in memory, for minutes, and goes as Lockra locks.
import {
  type BrowserApi,
  type MessageListener,
  type MessageSender,
  type Port,
  type Tab,
  TARGET,
} from "../browser/api";
import type {
  FillAnswer,
  ItemSummary,
  Policy,
  QueryAnswer,
  ScannedAnswer,
} from "../protocol/schemas";
import {
  type BackgroundMessage,
  type ContentMessage,
  FILL_COMMAND,
  type FocusAnswer,
  type InlineAction,
  type InlineView,
  MENU_COMMAND,
  type MenuAnswer,
  type MenuItem,
  type MenuSide,
  PORT_INLINE,
  PORT_OPTIONS,
  PORT_POPUP,
  type PopupEvent,
  type PopupRequest,
  type PopupState,
  SCAN_COMMAND,
  type Screen,
  type ScannedView,
  type SiteView,
  type StartAnswer,
} from "../shared/messages";
import { syncContentScript } from "./access";
import { type Codec, canvasCodec, fitCapture } from "./capture";
import type { Clock } from "./clock";
import type { Connection, ConnectionView } from "./connection";
import { type FramesOf, type TrustedFrame, factsForFrame, factsFromSender, webUrl } from "./frames";
import { type InlineFrame, InlineFrames } from "./inline-frames";
import { chooseFrame, probe } from "./shortcut";
import { type Scan, type ScanRecord, type Submission, TabMemory } from "./tabs";
import type { SelfUpdate } from "./update";
import { contentMessage, inlineMessage, popupMessage } from "./validate";
import { browserListsPasswords } from "../popup/browser-features";
import { avoidBrowserList, menuOnFocus } from "../shared/prefs";

export interface ControllerDeps {
  api: BrowserApi;
  connection: Connection;
  clock: Clock;
  extensionVersion: string;
  /** Its own update, from the folder Lockra keeps it in. */
  update: SelfUpdate;
  /** What draws a scan's capture smaller (the browser's createImageBitmap and OffscreenCanvas
   *  unless the tests give theirs). */
  codec?: Codec;
}

interface PopupContext {
  tab: Tab | null;
  /** The frame a fill from the popup goes to, picked as it opened. */
  frame: TrustedFrame | null;
  site: SiteView | null;
}

const SNAPSHOT = "snapshot";
/** How soon a reload put off by a request or a pairing under way is tried again. */
const UPDATE_RETRY_MS = 5_000;
const MAX_FRAME_HEIGHT = 560;
/** From how many logins a list gets its search box. */
const SEARCH_FROM = 2;
/** What a one-time code looks like: six to eight digits. */
const ONE_TIME_CODE = /^\d{6,8}$/;
/** The right-click menu's item that scans the page for a QR code. */
const SCAN_MENU = "lockra-scan-qr";
/** How long after the background put the content script in an open page that page's start counts
 *  as the injection's (it comes at once): a page loaded later is one that loaded. */
const INJECTED_MS = 10_000;
/** The least time between two of a scanned account's codes asked for its card: a page's QR code
 *  may give a time step of a second, and the card must not wear out the extension's requests. */
const MIN_REFRESH_MS = 5_000;

function menuItem(item: ItemSummary): MenuItem {
  return { title: item.title, username: item.username || item.email, downgrade: item.downgrade };
}

/** The menu's list of `items`, searchable when there are several. */
function listView(site: string, items: ItemSummary[], code = false): InlineView {
  return {
    view: "list",
    site,
    items: items.map(menuItem),
    active: 0,
    ...(code ? { code: true } : {}),
    ...(items.length >= SEARCH_FROM ? { search: "" } : {}),
  };
}

/** The logins whose title, user name or email address hold `text`, without regard to case. */
function searched(items: ItemSummary[], text: string): ItemSummary[] {
  const needle = text.trim().toLocaleLowerCase();
  if (!needle) return items;
  return items.filter((item) =>
    [item.title, item.username, item.email].some((part) =>
      part.toLocaleLowerCase().includes(needle),
    ),
  );
}

/** A sign-up form in the tab's memory: its frame, its document (its address where the browser
 *  gives no document id) and the page's rules. */
function formKey(
  frame: TrustedFrame,
  rules: { rules: string | null; minlength: number | null; maxlength: number | null },
): string {
  return JSON.stringify([
    frame.frameId,
    frame.documentId ?? frame.facts.frame_url,
    rules.rules,
    rules.minlength,
    rules.maxlength,
  ]);
}

function hostOf(url: string): string {
  try {
    return new URL(url).host;
  } catch {
    return "";
  }
}

/** The tab's scan as Lockra answered it, for the page `frame`; `before`: what the tab held of it
 *  (its title stays the scan's, a code still on the clipboard stays copied, a login linked stays
 *  linked). */
function scanOf(frame: TrustedFrame, answer: ScannedAnswer, before?: Scan): Scan {
  const sameCode = before !== undefined && before.code === answer.code;
  return {
    frame,
    entryId: answer.entry_id,
    issuer: answer.issuer,
    account: answer.account,
    added: before?.added ?? answer.added,
    code: answer.code,
    validFrom: answer.valid_from_ms,
    validUntil: answer.valid_until_ms,
    until: answer.until_ms,
    copied: answer.copied || (sameCode && before.copied),
    fill: answer.fill,
    link: answer.link
      ? { itemId: answer.link.item_id, title: answer.link.title, username: answer.link.username }
      : null,
    ...(before?.linked === undefined ? {} : { linked: before.linked }),
  };
}

/** What the scan's card shows of it: no id, and no login to link once one is. */
function scannedView(scan: Scan): ScannedView {
  return {
    site: hostOf(scan.frame.facts.top_url),
    issuer: scan.issuer,
    account: scan.account,
    added: scan.added,
    code: scan.code,
    validFrom: scan.validFrom,
    validUntil: scan.validUntil,
    until: scan.until,
    fill: scan.fill,
    link:
      scan.link && scan.linked === undefined
        ? { title: scan.link.title, username: scan.link.username }
        : null,
    ...(scan.copied ? { copied: true } : {}),
    ...(scan.missing ? { missing: true } : {}),
    ...(scan.linked === undefined ? {} : { linked: scan.linked }),
  };
}

export class Controller {
  private readonly api: BrowserApi;
  private readonly connection: Connection;
  private readonly memory: TabMemory;
  private readonly frames = new InlineFrames();
  private readonly popups = new Map<Port, PopupContext>();
  private readonly options = new Set<Port>();
  private readonly framesOf: FramesOf;
  private policy: Policy | null = null;
  private paused = false;
  private access = false;
  /** The site access, read as the background starts: a page whose message started it is answered
   *  once it is known. */
  private accessRead: Promise<void> = Promise.resolve();
  /** The last sync of the site access: the next one starts after it (`syncAccess`). */
  private accessSynced: Promise<void> = Promise.resolve();
  /** The tabs `injectOpenPages` put the content script in, and when: their pages did not load, so
   *  nothing is filled as a page loads. */
  private readonly injected = new Map<number, number>();
  private unlockAsked = false;
  private shortcut = "";
  private lastSession: ConnectionView["session"] = "none";
  /** Lockra's version at the last hello: a new one may come with a new copy in the folder. */
  private lastAppVersion: string | null = null;
  private updateTimer: number | undefined;
  /** Lockra adds the account of a page's QR code (its status says so). */
  private scanQr = false;
  /** Per tab, when its scan's code comes to its end (or Lockra stops giving it). */
  private readonly scanTimers = new Map<number, number>();
  private readonly codec: Codec;

  constructor(private readonly deps: ControllerDeps) {
    this.api = deps.api;
    this.connection = deps.connection;
    this.memory = new TabMemory(deps.clock);
    this.framesOf = (tabId) => this.api.webNavigation.getAllFrames({ tabId });
    this.codec = deps.codec ?? canvasCodec;
  }

  install(): void {
    const api = this.api;
    api.runtime.onMessage.addListener(this.onMessage);
    api.runtime.onConnect.addListener((port) => this.onConnect(port));
    api.commands.onCommand.addListener((command, tab) => {
      if (command === FILL_COMMAND) void this.fillByShortcut(tab);
      if (command === MENU_COMMAND) void this.menuByShortcut(tab);
      if (command === SCAN_COMMAND) this.scanByUser(tab);
    });
    // At once, as the background starts: the click that woke it up comes to this listener.
    api.contextMenus.onClicked.addListener((info, tab) => {
      if (info.menuItemId === SCAN_MENU) this.scanByUser(tab);
    });
    // Site access granted: the pages open now get the content script too.
    api.permissions.onAdded.addListener(
      (added) => void this.syncAccess(true, (added.origins?.length ?? 0) > 0),
    );
    api.permissions.onRemoved.addListener(() => void this.syncAccess(true));
    api.runtime.onStartup.addListener(() => void this.syncAccess(true));
    // Registered content scripts do not survive an update (Firefox): register them again. Chromium
    // leaves the old copy's script in the pages open, cut off from the extension: they get this
    // one's. Firefox keeps the old copy's script and its background running (Firefox 158), the
    // frames that script opens blank: a second script there would sit beside it, so none goes in.
    api.runtime.onInstalled.addListener(() => void this.syncAccess(true, TARGET === "chromium"));
    // Nor do the menu's items in Firefox; in Chromium they would be made twice.
    api.runtime.onStartup.addListener(() => void this.createMenu());
    api.runtime.onInstalled.addListener(() => void this.createMenu());
    api.tabs.onRemoved.addListener((tabId) => {
      this.memory.forget(tabId);
      this.injected.delete(tabId);
      this.stopScanTimer(tabId);
      for (const frame of this.frames.inTab(tabId)) this.frames.close(frame.token);
    });
    // A tab back at the front: its scan's card shows a code that ended unseen, the next one comes.
    api.tabs.onActivated.addListener(({ tabId }) => void this.scanLooked(tabId));
    this.connection.subscribe((view) => this.onView(view));
    this.connection.onLocked(() => void this.locked());
    this.accessRead = this.syncAccess(false).catch(() => undefined);
    void this.readShortcut();
    void this.checkUpdate(true);
  }

  // ---- content scripts ---------------------------------------------------------------------

  private readonly onMessage: MessageListener = (raw, sender, sendResponse) => {
    if (sender.id !== this.api.runtime.id || !sender.tab) return undefined;
    const message = contentMessage(raw);
    if (!message) return undefined;
    this.content(message, sender).then(
      (answer) => sendResponse(answer),
      () => sendResponse(undefined),
    );
    return true;
  };

  private async content(message: ContentMessage, sender: MessageSender): Promise<unknown> {
    const tabId = sender.tab?.id ?? -1;
    switch (message.kind) {
      case "content.start":
        return this.contentStart(sender, message.top);
      case "content.focus":
        return this.focus(sender, message);
      case "content.otp": {
        const frame = await this.frameOf(sender);
        if (frame) await this.fillOtp(frame);
        return null;
      }
      case "content.next_step":
        return this.nextStep(sender);
      case "content.page_load":
        return this.pageLoad(sender);
      case "content.submitted":
        return this.submitted(sender, message.username, message.password);
      case "content.username":
        this.memory.rememberUsername(tabId, message.username);
        return null;
      case "content.key":
        return this.key(sender, message.token, message.key, message.allowed);
      case "content.closed": {
        const frame = this.frames.get(message.token);
        if (frame && frame.frame.tabId === tabId && frame.frame.frameId === sender.frameId)
          this.frames.close(frame.token);
        return null;
      }
    }
  }

  private async frameOf(sender: MessageSender): Promise<TrustedFrame | null> {
    const facts = await factsFromSender(sender, this.framesOf);
    return "error" in facts ? null : facts;
  }

  private async contentStart(sender: MessageSender, top: boolean): Promise<StartAnswer> {
    this.connection.ensure(true);
    // The page that woke the background up asks before it has read its site access; told none,
    // the page's content script would listen to nothing until the page loads again.
    await this.accessRead;
    const tabId = sender.tab?.id ?? -1;
    const isTop = top && sender.frameId === 0;
    const loaded = !(isTop && this.tookInjection(tabId));
    const answer: StartAnswer = {
      features: this.access,
      otp: this.memory.codeDue(tabId) !== null && (this.policy?.fill_otp ?? true),
      // Not known yet as the background starts (no policy read, no session): the page asks, and
      // `pageLoad` waits for the session and the app's answer.
      pageLoad: isTop && loaded && this.policy?.on_page_load !== false,
      prompt: null,
      nextStep: this.memory.step(tabId) !== null,
    };
    const submission = isTop ? this.memory.submission(tabId) : null;
    if (submission) {
      // The page went on after the form was sent: this document shows the prompt.
      const frame = await this.frameOf(sender);
      if (frame) answer.prompt = this.openPrompt(submission, frame).token;
    }
    return answer;
  }

  private async focus(
    sender: MessageSender,
    message: Extract<ContentMessage, { kind: "content.focus" }>,
  ): Promise<FocusAnswer> {
    const none: FocusAnswer = { token: null };
    const frame = await this.frameOf(sender);
    if (!frame) return none;
    if (message.form === "otp") {
      // A code the page says it sent (by mail, by text message) is not the login's: none goes in
      // by itself, and the menu opens only from the field's mark.
      if (message.sent !== true && (await this.fillOtp(frame))) return none;
      return this.codeMenu(frame, message);
    }
    // In-page help only with a session; the popup says what is missing otherwise.
    if (!(await this.session())) return none;
    if (message.form === "signup") {
      if (!(await this.opensNow(message))) return { token: null, mark: true };
      return this.openSignup(frame, message.signup);
    }
    const answer = await this.query(frame);
    if (!answer || answer.never_fill || answer.items.length === 0) return none;
    if (answer.cross_origin && answer.policy.cross_origin_frames !== "ask") return none;
    if (!(await this.opensNow(message))) return { token: null, mark: true };
    const opened = this.frames.open({
      kind: "menu",
      frame,
      frameUrl: frame.facts.frame_url,
      view: listView(answer.site, answer.items),
      items: answer.items,
      all: answer.items,
      policy: answer.policy,
      item: null,
      generated: null,
      trigger: "inline_menu",
    });
    return { token: opened.token, side: await this.menuSide() };
  }

  /** Whether a session with Lockra is open for a field's focus, waiting a moment for one that is
   *  opening: the page's message may have started the background, whose session comes after, and
   *  a field the page focused as it loaded asks only once. */
  private async session(): Promise<boolean> {
    if (this.connection.view.session === "open") return true;
    this.connection.ensure(true);
    return this.connection.sessionReady();
  }

  /** The menu opens now: the user clicked the field's mark, or it opens as a field gets the focus
   *  (the options page's choice, read each time so a change counts at once). */
  private async opensNow(
    message: Extract<ContentMessage, { kind: "content.focus" }>,
  ): Promise<boolean> {
    return message.explicit === true || (await menuOnFocus(this.api.storage.local));
  }

  /** Where the menu opens: above the field where the browser may list its own passwords under it,
   *  as Chrome and Firefox do (the options page's choice, on by default), below it otherwise. */
  private async menuSide(): Promise<MenuSide> {
    if (!(await avoidBrowserList(this.api.storage.local))) return "below";
    return (await browserListsPasswords(this.api)) ? "above" : "below";
  }

  private async query(frame: TrustedFrame): Promise<QueryAnswer | null> {
    const outcome = await this.connection.request({
      op: "query",
      ...frame.facts,
      purpose: "fill",
      username: "",
      password: "",
    });
    if (!outcome.ok) return null;
    this.policy = outcome.value.policy;
    return outcome.value;
  }

  private async openSignup(
    frame: TrustedFrame,
    signup: Extract<ContentMessage, { kind: "content.focus" }>["signup"],
  ): Promise<FocusAnswer> {
    const rules = signup ?? { rules: null, minlength: null, maxlength: null, username: "" };
    // One password for the form: the confirm field's menu offers the one the first field's did.
    const form = formKey(frame, rules);
    let password = this.memory.generatedFor(frame.tabId, form)?.password ?? null;
    let username = rules.username;
    if (password === null) {
      const made = await this.generate(frame, rules);
      if (!made) return { token: null };
      password = made.password;
      if (rules.username.trim() === "") username = made.username;
      this.memory.rememberGenerated(frame.tabId, { form, password, saved: null });
    }
    const opened = this.frames.open({
      kind: "menu",
      frame,
      frameUrl: frame.facts.frame_url,
      view: {
        view: "signup",
        site: hostOf(frame.facts.frame_url),
        password,
        username,
        rules: rules.rules !== null,
      },
      items: [],
      policy: this.policy,
      item: null,
      generated: {
        password,
        username,
        rules: rules.rules,
        minlength: rules.minlength,
        maxlength: rules.maxlength,
      },
      trigger: "inline_menu",
    });
    return { token: opened.token, side: await this.menuSide() };
  }

  private async generate(
    frame: TrustedFrame,
    rules: { rules: string | null; minlength: number | null; maxlength: number | null },
  ): Promise<{ password: string; username: string } | null> {
    const outcome = await this.connection.request({
      op: "generate",
      ...frame.facts,
      rules: rules.rules,
      minlength: rules.minlength,
      maxlength: rules.maxlength,
      save: null,
    });
    return outcome.ok
      ? { password: outcome.value.password, username: outcome.value.username }
      : null;
  }

  /** The code of the login just filled in this tab, into the frame's code field: whether Lockra
   *  gave one (a login filled on this site in the last five minutes, its code linked). Once: a page
   *  that asks again (its code refused, or one it sent by mail) gets the menu, as the app answers. */
  private async fillOtp(frame: TrustedFrame): Promise<boolean> {
    const itemId = this.memory.codeDue(frame.tabId);
    if (!itemId) return false;
    const outcome = await this.connection.request({ op: "otp", item_id: itemId, ...frame.facts });
    if (!outcome.ok) return false;
    this.memory.codeGiven(frame.tabId);
    await this.send(frame, {
      kind: "fill.otp",
      code: outcome.value.code,
      submit: outcome.value.submit,
    });
    return true;
  }

  /** A code field no fill of the last minutes goes with (the time is up, the background started
   *  again, or the sign-in's first steps were typed): the menu offers the site's logins that have
   *  a code, and the chosen one's goes in. The user's choice, as from the popup. */
  private async codeMenu(
    frame: TrustedFrame,
    message: Extract<ContentMessage, { kind: "content.focus" }>,
  ): Promise<FocusAnswer> {
    const none: FocusAnswer = { token: null };
    if (!(await this.session())) return none;
    const answer = await this.query(frame);
    if (!answer || answer.never_fill) return none;
    const items = answer.items.filter((item) => item.has_totp);
    if (items.length === 0) return none;
    if (answer.cross_origin && answer.policy.cross_origin_frames !== "ask") return none;
    const opens = message.sent === true ? message.explicit === true : await this.opensNow(message);
    if (!opens) return { token: null, mark: true };
    const opened = this.frames.open({
      kind: "menu",
      frame,
      frameUrl: frame.facts.frame_url,
      view: listView(answer.site, items, true),
      items,
      all: items,
      policy: answer.policy,
      item: null,
      generated: null,
      trigger: "inline_menu",
      code: true,
    });
    return { token: opened.token, side: await this.menuSide() };
  }

  /** The next step of a sign-in the user started: the password of the login whose user name the
   *  step before took, filled once (the app checks the same, and that it is moments later on the
   *  same site). */
  private async nextStep(sender: MessageSender): Promise<null> {
    const frame = await this.frameOf(sender);
    if (!frame) return null;
    const itemId = this.memory.takeStep(frame.tabId);
    if (!itemId) return null;
    const outcome = await this.connection.request({
      op: "fill",
      item_id: itemId,
      ...frame.facts,
      trigger: "next_step",
      allow_http: false,
    });
    if (outcome.ok) await this.deliver(frame, outcome.value, { continues: false });
    return null;
  }

  private async pageLoad(sender: MessageSender): Promise<null> {
    if (this.policy?.on_page_load === false) return null;
    const frame = await this.frameOf(sender);
    if (!frame || frame.frameId !== 0 || !(await this.session())) return null;
    const answer = await this.query(frame);
    // The app checks every condition again; one match is the first of them.
    if (!answer || answer.items.length !== 1 || !answer.policy.on_page_load) return null;
    const item = answer.items[0];
    if (!item) return null;
    const outcome = await this.connection.request({
      op: "fill",
      item_id: item.item_id,
      ...frame.facts,
      trigger: "page_load",
      allow_http: false,
    });
    if (outcome.ok) await this.deliver(frame, outcome.value, { continues: false });
    return null;
  }

  private async submitted(sender: MessageSender, typed: string, password: string): Promise<null> {
    if (password === "") return null;
    const frame = await this.frameOf(sender);
    if (!frame) return null;
    const username = typed.trim() !== "" ? typed : (this.memory.username(frame.tabId) ?? "");
    const previous = this.memory.submission(frame.tabId);
    // The same form reported twice (its submit, then the page going away).
    if (previous && previous.username === username && previous.password === password) return null;
    const outcome = await this.connection.request({
      op: "query",
      ...frame.facts,
      purpose: "save",
      username,
      password,
    });
    if (!outcome.ok || !outcome.value.save || outcome.value.save.action === "none") return null;
    const advice = outcome.value.save;
    const item = outcome.value.items.find((i) => i.item_id === advice.item_id) ?? null;
    // A code sent as a password: the login it belongs to is the one to update, or the one filled
    // in this tab moments before (the sign-in's first page); without a code of its own, Lockra
    // can link one.
    const filled = this.memory.filledItem(frame.tabId);
    const owner =
      advice.action === "update" && item
        ? item
        : (outcome.value.items.find((i) => i.item_id === filled) ?? null);
    const link = ONE_TIME_CODE.test(password.trim()) && owner && !owner.has_totp ? owner : null;
    const submission: Submission = {
      username,
      password,
      frame,
      action:
        advice.action === "update" && item
          ? "update"
          : advice.action === "add_username" && item
            ? "username"
            : "save",
      item,
      link,
      site: outcome.value.site,
    };
    this.memory.rememberSubmission(frame.tabId, submission);
    const top = await this.topFrame(frame.tabId);
    if (top) {
      const opened = this.openPrompt(submission, top);
      await this.send(top, { kind: "prompt.open", token: opened.token }).catch(() => undefined);
    }
    return null;
  }

  private async topFrame(tabId: number): Promise<TrustedFrame | null> {
    const tab = await this.api.tabs.get(tabId).catch(() => null);
    const facts = await factsForFrame({ tabId, frameId: 0, tabUrl: tab?.url }, this.framesOf);
    return "error" in facts ? null : facts;
  }

  private openPrompt(submission: Submission, top: TrustedFrame): InlineFrame {
    // A field the page masks as a password may have taken a one-time code (NDKEY's ADFS adapter):
    // the prompt says so, and its user may take it for one.
    const code = ONE_TIME_CODE.test(submission.password.trim())
      ? { code: true, ...(submission.link ? { link: menuItem(submission.link) } : {}) }
      : {};
    const view: InlineView =
      submission.action === "update" && submission.item
        ? {
            view: "update",
            site: submission.site,
            item: menuItem(submission.item),
            password: submission.password,
            ...code,
          }
        : submission.action === "username" && submission.item
          ? {
              view: "username",
              site: submission.site,
              item: menuItem(submission.item),
              username: submission.username,
            }
          : {
              view: "save",
              site: submission.site,
              title: submission.site,
              username: submission.username,
              password: submission.password,
              ...code,
            };
    return this.frames.open({
      kind: "prompt",
      frame: top,
      frameUrl: top.facts.frame_url,
      view,
      items: [],
      policy: this.policy,
      item: submission.item,
      generated: null,
      trigger: "inline_menu",
    });
  }

  private async key(
    sender: MessageSender,
    token: string,
    key: "ArrowDown" | "ArrowUp" | "Enter" | "Escape",
    allowed: boolean,
  ): Promise<null> {
    const frame = this.frames.get(token);
    if (!frame || frame.frame.tabId !== sender.tab?.id || frame.frame.frameId !== sender.frameId)
      return null;
    const view = frame.view;
    if (key === "Escape") return this.close(frame);
    if (key === "ArrowDown" || key === "ArrowUp") {
      this.move(frame, key === "ArrowDown" ? 1 : -1);
      return null;
    }
    if (key !== "Enter" || frame.busy) return null;
    if (!allowed || frame.visible === false) return this.close(frame);
    const action: InlineAction | null =
      view.view === "list"
        ? { type: "choose", index: view.active }
        : view.view === "signup"
          ? { type: "use" }
          : view.view === "confirm"
            ? { type: "fill" }
            : null;
    if (!action) return null;
    frame.busy = true;
    try {
      await this.perform(frame, action);
    } finally {
      frame.busy = false;
    }
    return null;
  }

  /** The list's choice one row down or up, round its end. */
  private move(frame: InlineFrame, step: 1 | -1): void {
    const view = frame.view;
    if (view.view !== "list" || view.items.length === 0) return;
    this.show(frame, {
      ...view,
      active: (view.active + step + view.items.length) % view.items.length,
    });
  }

  /** The list narrowed to what its search box holds; its choice starts again at the top. */
  private search(frame: InlineFrame, text: string): void {
    const view = frame.view;
    if (view.view !== "list" || view.search === undefined) return;
    frame.items = searched(frame.all ?? frame.items, text);
    this.show(frame, { ...view, items: frame.items.map(menuItem), active: 0, search: text });
  }

  /** Tell a content script, in the document it spoke from. */
  private send(frame: TrustedFrame, message: BackgroundMessage): Promise<unknown> {
    // Firefox checks the options strictly and takes no documentId there.
    const options =
      TARGET === "chromium" && frame.documentId
        ? { frameId: frame.frameId, documentId: frame.documentId }
        : { frameId: frame.frameId };
    return this.api.tabs.sendMessage(frame.tabId, message, options);
  }

  /** Send a fill to its frame. A fill the user asked for that put the user name in alone (the
   *  first step of a sign-in in two) leaves its password waiting for the next step; one that put
   *  the password in ends it. `continues: false`: a fill as the page loads, or the next step's own,
   *  starts no next step. */
  private async deliver(
    frame: TrustedFrame,
    answer: FillAnswer,
    options: { newPassword?: boolean; continues?: boolean } = {},
  ): Promise<void> {
    const values = {
      username: answer.username,
      password: answer.password,
      fields: answer.fields,
      otp: answer.otp,
      submit: answer.submit,
    };
    const result = await this.send(frame, {
      kind: "fill",
      values: options.newPassword ? { ...values, newPassword: true } : values,
    }).catch(() => undefined);
    this.memory.rememberFill(frame.tabId, answer.item_id);
    const put = filledParts(result);
    // The code went in with the fill: its next step has had it.
    if (put.code) this.memory.codeGiven(frame.tabId);
    if (put.password) this.memory.dropStep(frame.tabId);
    else if (put.filled > 0 && options.continues !== false && !options.newPassword)
      this.memory.rememberStep(frame.tabId, answer.item_id);
  }

  // ---- the inline frames ---------------------------------------------------------------------

  private onConnect(port: Port): void {
    const url = port.sender?.url ?? "";
    // One of the extension's own pages: its id, its scheme, its path. (The inline frame's address
    // carries a dynamic id in Chromium, so the origin is not compared.)
    const own = new URL(this.api.runtime.getURL("")).protocol;
    const from = (page: string) => {
      if (port.sender?.id !== this.api.runtime.id) return false;
      try {
        const address = new URL(url);
        return address.protocol === own && address.pathname === `/${page}`;
      } catch {
        return false;
      }
    };
    if (port.name === PORT_INLINE && from("inline.html") && port.sender?.tab)
      return this.inlineConnected(port);
    if (port.name === PORT_POPUP && from("popup.html")) return this.pageConnected(port, "popup");
    if (port.name === PORT_OPTIONS && from("options.html"))
      return this.pageConnected(port, "options");
    port.disconnect();
  }

  private inlineConnected(port: Port): void {
    port.onMessage.addListener((raw) => void this.inline(port, raw));
    port.onDisconnect.addListener(() => {
      const frame = this.frames.byPort(port);
      if (frame) frame.port = null;
      void this.checkUpdate(false);
    });
  }

  private async inline(port: Port, raw: unknown): Promise<void> {
    const message = inlineMessage(raw);
    if (!message) return;
    if (message.kind === "hello") return this.inlineHello(port, message.token);
    const frame = this.frames.byPort(port);
    if (!frame) return;
    switch (message.kind) {
      case "size": {
        const height = Math.max(0, Math.min(MAX_FRAME_HEIGHT, Math.ceil(message.height)));
        await this.send(frame.frame, { kind: "frame.resize", token: frame.token, height }).catch(
          () => undefined,
        );
        return;
      }
      case "visible":
        frame.visible = message.visible;
        return;
      case "search":
        this.search(frame, message.text);
        return;
      case "key":
        this.move(frame, message.key === "ArrowDown" ? 1 : -1);
        return;
      case "action": {
        if (message.action.type === "close") {
          await this.close(frame);
          return;
        }
        // One action at a time: a second click (a double click) while the first is under way
        // does nothing more.
        if (frame.busy) return;
        frame.busy = true;
        try {
          const verdict = await this.verify(frame, message.point, message.trusted);
          // Too soon after the frame showed or moved: nothing yet, and it stays, so that the
          // user's next click lands in it rather than on the page under it.
          if (verdict === "too_soon") return;
          if (verdict !== "ok") {
            await this.close(frame);
            return;
          }
          // Closed by what the click did, the frame stays a moment where it was (content/agent.ts):
          // a double click's second click lands in it.
          frame.held = message.point !== null;
          await this.perform(frame, message.action);
        } finally {
          frame.busy = false;
          frame.held = false;
        }
      }
    }
  }

  /** The frame brings a token: it must be the one handed out for this tab, and sit right under the
   *  frame it was handed to. Anything else is shown nothing. */
  private async inlineHello(port: Port, token: string): Promise<void> {
    const frame = this.frames.get(token);
    const sender = port.sender;
    let valid =
      frame !== undefined &&
      frame.port === null &&
      sender?.tab?.id === frame.frame.tabId &&
      sender.frameId !== undefined;
    if (valid && frame && sender) {
      const tree = await this.framesOf(frame.frame.tabId).catch(() => null);
      const self = tree?.find((f) => f.frameId === sender.frameId);
      // Where the browser lists the frame, it must sit under the one that asked for it. Chromium's
      // webNavigation leaves the extension's own frames out (the browser smoke test found): there
      // the token binds it, which only the content script that made the frame was handed, and
      // which only ever went into that frame's address, inside a closed shadow root.
      valid =
        self === undefined
          ? TARGET === "chromium" && tree !== null
          : self.parentFrameId === frame.frame.frameId;
    }
    if (!valid || !frame) {
      port.disconnect();
      return;
    }
    frame.port = port;
    port.postMessage({ kind: "view", view: frame.view, build: LOCKRA_BUILD });
  }

  /** Whether a click counts, as the content script's checks say (content/clickjack.ts):
   *  `too_soon`, the frame had not shown unmoved for 300 ms yet. */
  private async verify(
    frame: InlineFrame,
    point: { x: number; y: number } | null,
    trusted: boolean,
  ): Promise<"ok" | "too_soon" | "refused"> {
    if (!trusted || frame.visible === false) return "refused";
    try {
      const answer = await this.send(frame.frame, {
        kind: "frame.verify",
        token: frame.token,
        point,
        trusted,
        visible: frame.visible,
      });
      if (typeof answer !== "object" || answer === null) return "refused";
      if ("ok" in answer && answer.ok === true) return "ok";
      return "reason" in answer && answer.reason === "too_soon" ? "too_soon" : "refused";
    } catch {
      return "refused";
    }
  }

  private show(frame: InlineFrame, view: InlineView): void {
    frame.view = view;
    try {
      frame.port?.postMessage({ kind: "view", view, build: LOCKRA_BUILD });
    } catch {
      frame.port = null;
    }
  }

  private async close(frame: InlineFrame): Promise<null> {
    this.frames.close(frame.token);
    const hold = frame.held === true ? { hold: true as const } : {};
    await this.send(frame.frame, { kind: "frame.close", token: frame.token, ...hold }).catch(
      () => undefined,
    );
    return null;
  }

  private notice(frame: InlineFrame, refusal: string): void {
    const site = "site" in frame.view ? frame.view.site : hostOf(frame.frameUrl);
    this.show(frame, { view: "notice", site, refusal });
  }

  private async perform(frame: InlineFrame, action: InlineAction): Promise<void> {
    // A scan's card (as this side shows it, whatever the frame says): its buttons are its own.
    if (frame.view.view === "scanned") return this.cardAction(frame, action);
    switch (action.type) {
      case "remove": {
        const item = frame.items[action.index];
        if (!item || frame.view.view !== "list") return;
        frame.item = item;
        return this.show(frame, { view: "delete", site: frame.view.site, item: menuItem(item) });
      }
      case "delete": {
        const item = frame.item;
        if (!item || frame.view.view !== "delete") return;
        return this.deleteFrom(frame, item, frame.view.site);
      }
      case "choose": {
        const item = frame.items[action.index];
        if (!item) return;
        frame.item = item;
        if (frame.policy?.confirm_fill)
          return this.show(frame, { view: "confirm", item: menuItem(item) });
        if (item.downgrade) return this.showHttp(frame, item);
        return this.fillFrom(frame, item, false);
      }
      case "fill": {
        const item = frame.item;
        if (!item) return;
        if (item.downgrade) return this.showHttp(frame, item);
        return this.fillFrom(frame, item, false);
      }
      case "allow_http":
        if (frame.item) await this.fillFrom(frame, frame.item, true);
        return;
      case "use":
        return this.useGenerated(frame);
      case "regenerate": {
        const generated = frame.generated;
        if (!generated || frame.view.view !== "signup") return;
        const made = await this.generate(frame.frame, generated);
        if (!made) return;
        frame.generated = { ...generated, password: made.password };
        // The form's next menus offer the new one; a login already saved from it stays its own.
        const form = formKey(frame.frame, generated);
        const saved = this.memory.generatedFor(frame.frame.tabId, form)?.saved ?? null;
        this.memory.rememberGenerated(frame.frame.tabId, { form, password: made.password, saved });
        this.show(frame, { ...frame.view, password: made.password, copied: false });
        return;
      }
      case "copy":
        return this.copyGenerated(frame);
      case "save":
      case "update":
      case "username":
      case "dismiss":
      case "never":
      case "code":
      case "link_code":
        return this.answerPrompt(frame, action);
      case "close":
        await this.close(frame);
    }
  }

  private showHttp(frame: InlineFrame, item: ItemSummary): void {
    this.show(frame, {
      view: "http",
      site: "site" in frame.view ? frame.view.site : hostOf(frame.frameUrl),
      item: menuItem(item),
    });
  }

  /** The facts of the menu's frame now: still the same document (and URL, without a documentId). */
  private async refreshed(frame: InlineFrame): Promise<TrustedFrame | null> {
    const tab = await this.api.tabs.get(frame.frame.tabId).catch(() => null);
    const picked = {
      tabId: frame.frame.tabId,
      frameId: frame.frame.frameId,
      tabUrl: tab?.url,
      ...(frame.frame.documentId === undefined
        ? { url: frame.frameUrl }
        : { documentId: frame.frame.documentId }),
    };
    const facts = await factsForFrame(picked, this.framesOf);
    return "error" in facts ? null : facts;
  }

  private async fillFrom(frame: InlineFrame, item: ItemSummary, allowHttp: boolean): Promise<void> {
    const facts = await this.refreshed(frame);
    if (!facts) {
      await this.close(frame);
      return;
    }
    // A login that asks first waits for the user in Lockra (as does a frame under the `ask` rule).
    if (item.protection !== "fill" || facts.facts.frame_chain.length > 0)
      this.show(frame, { view: "waiting", item: menuItem(item) });
    const outcome = await this.connection.request({
      op: "fill",
      item_id: item.item_id,
      ...facts.facts,
      trigger: frame.trigger,
      allow_http: allowHttp,
    });
    if (!outcome.ok) {
      if (outcome.error === "http_downgrade") return this.showHttp(frame, item);
      return this.notice(frame, outcome.error);
    }
    // A code field's menu is for the code alone: a login whose code Lockra does not fill says so.
    if (frame.code === true && outcome.value.otp === null) return this.notice(frame, "protected");
    await this.deliver(facts, outcome.value, { continues: frame.code !== true });
    await this.close(frame);
  }

  /** The login the user agreed to delete, gone from Lockra; the list shows again without it, or
   *  closes when it was the last. A login that asks first waits for the proof in Lockra. */
  private async deleteFrom(frame: InlineFrame, item: ItemSummary, site: string): Promise<void> {
    const facts = await this.refreshed(frame);
    if (!facts) {
      await this.close(frame);
      return;
    }
    if (item.protection !== "fill") this.show(frame, { view: "waiting", item: menuItem(item) });
    const outcome = await this.connection.request({
      op: "delete",
      item_id: item.item_id,
      ...facts.facts,
    });
    if (!outcome.ok) return this.notice(frame, outcome.error);
    const left = (frame.all ?? frame.items).filter((i) => i.item_id !== item.item_id);
    if (left.length === 0) {
      await this.close(frame);
      return;
    }
    frame.all = left;
    frame.items = left;
    frame.item = null;
    this.show(frame, listView(site, left, frame.code === true));
  }

  /** A sign-up form's generated password: saved at once as a new login, then filled into every
   *  new-password field. The form's login is saved once: used again it is filled only, and a
   *  password generated after it changes that login's. */
  private async useGenerated(frame: InlineFrame): Promise<void> {
    const generated = frame.generated;
    if (!generated) return;
    const facts = await this.refreshed(frame);
    if (!facts) {
      await this.close(frame);
      return;
    }
    const tabId = frame.frame.tabId;
    const form = formKey(frame.frame, generated);
    const before = this.memory.generatedFor(tabId, form)?.saved ?? null;
    let itemId: string;
    if (before && before.password === generated.password) {
      itemId = before.itemId;
    } else if (before) {
      const updated = await this.connection.request({
        op: "update",
        item_id: before.itemId,
        ...facts.facts,
        password: generated.password,
      });
      if (!updated.ok) return this.notice(frame, updated.error);
      itemId = before.itemId;
    } else {
      const saved = await this.connection.request({
        op: "save",
        ...facts.facts,
        title: "",
        username: generated.username,
        password: generated.password,
        group: null,
      });
      if (!saved.ok) return this.notice(frame, saved.error);
      itemId = saved.value.item_id;
    }
    this.memory.rememberGenerated(tabId, {
      form,
      password: generated.password,
      saved: { itemId, password: generated.password },
    });
    await this.deliver(
      facts,
      {
        item_id: itemId,
        username: generated.username,
        password: generated.password,
        fields: [],
        otp: null,
        submit: false,
      },
      { newPassword: true },
    );
    await this.close(frame);
  }

  /** The sign-up menu's password on the clipboard: Lockra copies it (only one it made for this
   *  site) and clears it as it clears a login's. */
  private async copyGenerated(frame: InlineFrame): Promise<void> {
    const generated = frame.generated;
    if (!generated || frame.view.view !== "signup") return;
    const facts = await this.refreshed(frame);
    if (!facts) {
      await this.close(frame);
      return;
    }
    const outcome = await this.connection.request({
      op: "copy_generated",
      ...facts.facts,
      password: generated.password,
    });
    if (!outcome.ok) return this.notice(frame, outcome.error);
    if (frame.view.view === "signup" && frame.view.password === generated.password)
      this.show(frame, { ...frame.view, copied: true });
  }

  private async answerPrompt(
    frame: InlineFrame,
    action: Extract<
      InlineAction,
      { type: "save" | "update" | "username" | "dismiss" | "never" | "code" | "link_code" }
    >,
  ): Promise<void> {
    const tabId = frame.frame.tabId;
    const submission = this.memory.submission(tabId);
    if (!submission) {
      await this.close(frame);
      return;
    }
    const facts = submission.frame.facts;
    let outcome: { ok: boolean; error?: string } = { ok: true };
    // The password as the user left it in the prompt: what the page sent, or their correction.
    if (action.type === "save" && action.password !== "") {
      outcome = await this.connection.request({
        op: "save",
        ...facts,
        title: action.title.trim(),
        username: action.username,
        password: action.password,
        group: action.group.trim() === "" ? null : action.group.trim(),
      });
    } else if (action.type === "update" && submission.item && action.password !== "") {
      outcome = await this.connection.request({
        op: "update",
        item_id: submission.item.item_id,
        ...facts,
        password: action.password,
      });
    } else if (action.type === "username" && submission.item && action.username.trim() !== "") {
      // The login keeps its password; the app adds the name only to a login that has none.
      outcome = await this.connection.request({
        op: "update",
        item_id: submission.item.item_id,
        ...facts,
        password: submission.password,
        username: action.username.trim(),
      });
    } else if (action.type === "never") {
      outcome = await this.connection.request({ op: "site_rule", kind: "never_save", ...facts });
    } else if (action.type === "link_code" && submission.link) {
      // Lockra comes up on the login with its code picker open: the user picks there.
      outcome = await this.connection.request({
        op: "link_code",
        item_id: submission.link.item_id,
        ...facts,
      });
    }
    if (!outcome.ok) return this.notice(frame, outcome.error ?? "invalid");
    this.memory.dropSubmission(tabId);
    await this.close(frame);
  }

  // ---- the shortcut --------------------------------------------------------------------------

  /** The frame a fill goes to without a field asking: the probe in every frame (shortcut.ts). */
  private async pickFrame(tab: Tab): Promise<TrustedFrame | null> {
    return (await this.pickTarget(tab))?.frame ?? null;
  }

  /** The frame `pickFrame` takes, and whether its active element is a field Lockra fills. */
  private async pickTarget(tab: Tab): Promise<{ frame: TrustedFrame; editable: boolean } | null> {
    const tabId = tab.id;
    if (tabId === undefined || !webUrl(tab.url)) return null;
    let results;
    try {
      results = await this.api.scripting.executeScript({
        target: { tabId, allFrames: true },
        func: probe,
      });
    } catch {
      return null;
    }
    const tree = await this.framesOf(tabId).catch(() => null);
    if (!tree) return null;
    const chosen = chooseFrame(results, tree);
    if (!chosen) return null;
    const facts = await factsForFrame(
      {
        tabId,
        frameId: chosen.frameId,
        tabUrl: tab.url,
        ...(chosen.documentId ? { documentId: chosen.documentId } : {}),
      },
      this.framesOf,
    );
    if ("error" in facts) return null;
    const editable = results.find((r) => r.frameId === chosen.frameId)?.result?.editable === true;
    return { frame: facts, editable };
  }

  /** The content script in a frame without site access (activeTab): put there on demand. */
  private async inject(frame: TrustedFrame): Promise<void> {
    try {
      await this.api.scripting.executeScript({
        target: { tabId: frame.tabId, frameIds: [frame.frameId] },
        files: ["content.js"],
      });
    } catch {
      // Already there, or out of reach: the fill's message says which.
    }
  }

  private async openPopup(): Promise<void> {
    try {
      await this.api.action?.openPopup?.();
    } catch {
      // Not from this context: the toolbar button shows the same.
    }
  }

  private async fillByShortcut(given?: Tab): Promise<void> {
    const tab = given?.id !== undefined ? given : await this.activeTab();
    if (tab?.id === undefined) return;
    this.connection.ensure();
    const frame = await this.pickFrame(tab);
    if (!frame) return;
    const outcome = await this.connection.request({
      op: "query",
      ...frame.facts,
      purpose: "fill",
      username: "",
      password: "",
    });
    if (!outcome.ok) {
      // Lockra locked, not paired, not running: the popup says so and offers what to do.
      await this.openPopup();
      return;
    }
    const answer = outcome.value;
    this.policy = answer.policy;
    const id = this.memory.cycle(
      frame.tabId,
      frame.frameId,
      answer.items.map((i) => i.item_id),
    );
    const item = answer.items.find((i) => i.item_id === id);
    if (!item) {
      await this.openPopup();
      return;
    }
    await this.inject(frame);
    if (answer.policy.confirm_fill || item.downgrade) {
      const view: InlineView = answer.policy.confirm_fill
        ? { view: "confirm", item: menuItem(item) }
        : { view: "http", site: answer.site, item: menuItem(item) };
      const opened = this.frames.open({
        kind: "menu",
        frame,
        frameUrl: frame.facts.frame_url,
        view,
        items: [item],
        policy: answer.policy,
        item,
        generated: null,
        trigger: "shortcut",
      });
      const side = await this.menuSide();
      await this.send(frame, { kind: "menu.open", token: opened.token, side }).catch(
        () => undefined,
      );
      return;
    }
    const filled = await this.connection.request({
      op: "fill",
      item_id: item.item_id,
      ...frame.facts,
      trigger: "shortcut",
      allow_http: false,
    });
    if (filled.ok) await this.deliver(frame, filled.value);
  }

  /** The menu shortcut: Lockra's menu on the focused field, whatever the field, with the logins
   *  that match the site as the menu on a field Lockra knows has them (the user's request,
   *  2026-10-22: pages Lockra has no rule for). Without a field, a login or an answer, the popup
   *  says what there is. */
  private async menuByShortcut(given?: Tab): Promise<void> {
    const tab = given?.id !== undefined ? given : await this.activeTab();
    if (tab?.id === undefined) return;
    this.connection.ensure();
    const target = await this.pickTarget(tab);
    if (!target) return;
    const { frame } = target;
    const answer = target.editable ? await this.query(frame) : null;
    const offered =
      answer !== null &&
      !answer.never_fill &&
      answer.items.length > 0 &&
      (!answer.cross_origin || answer.policy.cross_origin_frames === "ask");
    if (!offered) {
      await this.openPopup();
      return;
    }
    await this.inject(frame);
    const opened = this.frames.open({
      kind: "menu",
      frame,
      frameUrl: frame.facts.frame_url,
      view: listView(answer.site, answer.items),
      items: answer.items,
      all: answer.items,
      policy: answer.policy,
      item: null,
      generated: null,
      trigger: "inline_menu",
    });
    const side = await this.menuSide();
    const shown = await this.send(frame, { kind: "menu.open", token: opened.token, side }).catch(
      () => null,
    );
    if (!isMenuAnswer(shown) || !shown.opened) {
      this.frames.close(opened.token);
      await this.openPopup();
    }
  }

  // ---- a page's QR code --------------------------------------------------------------------

  /** The right-click menu's item, made again from nothing (an item left from before would have
   *  its id taken): in web pages, on an image, the page or a frame. */
  private async createMenu(): Promise<void> {
    const menus = this.api.contextMenus;
    try {
      await menus.removeAll();
      menus.create(
        {
          id: SCAN_MENU,
          title: this.api.i18n.getMessage("menuScan"),
          contexts: ["image", "page", "frame"],
          documentUrlPatterns: ["http://*/*", "https://*/*"],
        },
        () => {
          // Read, or the browser reports it unchecked (an item made twice at once).
          void this.api.runtime.lastError;
        },
      );
    } catch {
      // No menus in this browser: the command and the popup's button scan too.
    }
  }

  /** The menu's item or the command. Without a session the popup says what is missing: opened at
   *  once, in the user's action (Firefox opens it from nowhere else). */
  private scanByUser(given?: Tab): void {
    if (this.connection.view.session !== "open") {
      void this.openPopup();
      this.connection.ensure();
      return;
    }
    void this.scanInPage(given);
  }

  /** Scan the tab; its card, or why there is none, at the page's top right. A page that cannot
   *  show it leaves it to the popup, which shows the scan of its tab. */
  private async scanInPage(given?: Tab): Promise<void> {
    const tab = given?.id !== undefined ? given : await this.activeTab();
    const tabId = tab?.id;
    if (!tab || tabId === undefined) return;
    const record = await this.scan(tab);
    await this.rememberScan(tabId, record);
    if (!(await this.showScan(tabId, record))) await this.openPopup();
  }

  /** Scan the tab for a QR code: Lockra's answer, or why there is none. The page is fixed before
   *  the capture and checked again after it, the tab still its window's active one: what Lockra
   *  reads is what it is told it is of. */
  private async scan(tab: Tab): Promise<ScanRecord> {
    const tabId = tab.id;
    const windowId = tab.windowId;
    if (tabId === undefined || windowId === undefined || !webUrl(tab.url))
      return { failed: "capture_failed" };
    if (!this.scanQr) await this.readStatus();
    if (!this.scanQr) return { failed: "update_app" };
    // The tab's cards out of the picture.
    await Promise.all(this.frames.inTab(tabId).map((frame) => this.close(frame)));
    const page = await this.topFrame(tabId);
    if (!page || !(await this.activeIn(tabId, windowId))) return { failed: "navigated" };
    let capture: string;
    try {
      capture = await this.api.tabs.captureVisibleTab(windowId, { format: "png" });
    } catch {
      return { failed: "capture_failed" };
    }
    const fitted = await fitCapture(capture, this.codec);
    if ("error" in fitted) return { failed: fitted.error };
    if (!(await this.samePage(page)) || !(await this.activeIn(tabId, windowId)))
      return { failed: "navigated" };
    const outcome = await this.connection.request({
      op: "scan_qr",
      ...page.facts,
      image: fitted.image,
      reasons: true,
    });
    return outcome.ok ? scanOf(page, outcome.value) : { failed: outcome.error };
  }

  /** The tab is its window's active one: the one `captureVisibleTab` captures. */
  private async activeIn(tabId: number, windowId: number): Promise<boolean> {
    const tabs = await this.api.tabs.query({ active: true, windowId }).catch((): Tab[] => []);
    return tabs[0]?.id === tabId;
  }

  /** `frame` as it is now, still the same document (the same URL, without a documentId). */
  private async samePage(frame: TrustedFrame): Promise<TrustedFrame | null> {
    const tab = await this.api.tabs.get(frame.tabId).catch(() => null);
    const facts = await factsForFrame(
      {
        tabId: frame.tabId,
        frameId: frame.frameId,
        tabUrl: tab?.url,
        ...(frame.documentId === undefined
          ? { url: frame.facts.frame_url }
          : { documentId: frame.documentId }),
      },
      this.framesOf,
    );
    return "error" in facts ? null : facts;
  }

  /** The scan's card in the page, or the notice of why there is none; whether it showed. */
  private async showScan(tabId: number, record: ScanRecord): Promise<boolean> {
    const top = "failed" in record ? await this.topFrame(tabId) : record.frame;
    if (!top) return false;
    // With activeTab alone, the content script is not in the page yet.
    await this.inject(top);
    const view: InlineView =
      "failed" in record
        ? { view: "notice", site: hostOf(top.facts.top_url), refusal: record.failed, scan: true }
        : { view: "scanned", ...scannedView(record) };
    const opened = this.frames.open({
      kind: "prompt",
      frame: top,
      frameUrl: top.facts.frame_url,
      view,
      items: [],
      policy: this.policy,
      item: null,
      generated: null,
      trigger: "inline_menu",
    });
    try {
      await this.send(top, { kind: "prompt.open", token: opened.token });
      return true;
    } catch {
      this.frames.close(opened.token);
      return false;
    }
  }

  /** The tab's scan, when it holds an account. */
  private scanIn(tabId: number | undefined): Scan | null {
    if (tabId === undefined) return null;
    const record = this.memory.scanned(tabId);
    return record && !("failed" in record) ? record : null;
  }

  /** The scan's card open in the tab. */
  private scanCard(tabId: number): InlineFrame | undefined {
    return this.frames.inTab(tabId).find((frame) => frame.view.view === "scanned");
  }

  private popupsOf(tabId: number): [Port, PopupContext][] {
    return [...this.popups].filter(([, context]) => context.tab?.id === tabId);
  }

  /** The tab's scan, kept; its card and its popups show it (done once they were told), its next
   *  code is timed. */
  private rememberScan(tabId: number, record: ScanRecord): Promise<void> {
    this.memory.rememberScan(tabId, record);
    this.stopScanTimer(tabId);
    if (!("failed" in record)) {
      // At the end of the code's window (never sooner than MIN_REFRESH_MS from now), or when
      // Lockra stops giving the account's codes.
      const now = this.deps.clock.now();
      const next =
        record.validUntil === null
          ? record.until
          : Math.max(record.validUntil, now + MIN_REFRESH_MS);
      this.timeScan(tabId, Math.min(next, record.until));
      const card = this.scanCard(tabId);
      if (card) this.show(card, { view: "scanned", ...scannedView(record) });
    }
    return this.postScan(tabId);
  }

  /** The tab's scan gone: Lockra gives its codes no more. Its card stays to say why, or goes. */
  private forgetScan(tabId: number, card: "close" | "keep"): void {
    this.memory.dropScan(tabId);
    this.stopScanTimer(tabId);
    const open = this.scanCard(tabId);
    if (open && card === "close") void this.close(open);
    void this.postScan(tabId);
  }

  private stopScanTimer(tabId: number): void {
    this.deps.clock.clearTimeout(this.scanTimers.get(tabId));
    this.scanTimers.delete(tabId);
  }

  /** The tab's scan looked at again at `at`: its next code, or its end. */
  private timeScan(tabId: number, at: number): void {
    this.stopScanTimer(tabId);
    this.scanTimers.set(
      tabId,
      this.deps.clock.setTimeout(
        () => void this.scanDue(tabId),
        Math.max(0, at - this.deps.clock.now()),
      ),
    );
  }

  /** Someone sees the tab's scan: a popup opened on the tab, or its card in the page of the tab at
   *  the front of its window. */
  private async scanShown(tabId: number): Promise<boolean> {
    if (this.popupsOf(tabId).length > 0) return true;
    const card = this.scanCard(tabId);
    if (!card || card.port === null) return false;
    const tab = await this.api.tabs.get(tabId).catch(() => null);
    return tab?.active === true;
  }

  private async postScan(tabId: number): Promise<void> {
    await Promise.all(this.popupsOf(tabId).map(([port, context]) => this.post(port, context)));
  }

  /** The scan's code came to its end: the next one where someone sees its card or a popup (the
   *  next look asks otherwise: the popup opening, the tab coming to the front); once Lockra gives
   *  the account's codes no more, it goes with its card. A refusal shows in the card until then;
   *  an account Lockra no longer has, or no longer gives here, takes the card with it. */
  private async scanDue(tabId: number): Promise<void> {
    // Run by its timer, or at once (a popup, the tab at the front): no other timer is left for it.
    this.stopScanTimer(tabId);
    const scan = this.scanIn(tabId);
    if (!scan) return this.forgetScan(tabId, "close");
    if (scan.validUntil === null || !(await this.scanShown(tabId)))
      return this.timeScan(tabId, scan.until);
    const page = await this.topFrame(tabId);
    if (!page) return this.timeScan(tabId, scan.until);
    const next = await this.scannedCode(scan, page, false);
    if (typeof next !== "string") return;
    const card = this.scanCard(tabId);
    if (next === "no_match" || next === "not_found") {
      if (card) await this.close(card);
      return;
    }
    if (card?.view.view === "scanned") this.show(card, { ...card.view, error: next });
    if (this.scanIn(tabId)?.entryId === scan.entryId) this.timeScan(tabId, scan.until);
  }

  /** A popup opened on the tab: a code past its window comes again, the next one timed. */
  private async scanLooked(tabId: number | undefined): Promise<void> {
    const scan = this.scanIn(tabId);
    if (!scan || tabId === undefined) return;
    if (scan.validUntil !== null && scan.validUntil <= this.deps.clock.now())
      return this.scanDue(tabId);
    if (!this.scanTimers.has(tabId)) void this.rememberScan(tabId, scan);
  }

  /** The scanned account's code again for `facts`' frame (`copy`: on the clipboard too): the
   *  tab's scan as Lockra answers now, or its refusal (a scan it no longer gives codes for goes). */
  private async scannedCode(
    scan: Scan,
    facts: TrustedFrame,
    copy: boolean,
  ): Promise<Scan | string> {
    const tabId = scan.frame.tabId;
    const outcome = await this.connection.request({
      op: "scanned_code",
      entry_id: scan.entryId,
      ...facts.facts,
      copy,
    });
    const current = this.scanIn(tabId);
    if (!outcome.ok) {
      if (
        (outcome.error === "no_match" || outcome.error === "not_found") &&
        current?.entryId === scan.entryId
      )
        this.forgetScan(tabId, "keep");
      return outcome.error;
    }
    // Another scan meanwhile: this answer is not the tab's any more.
    if (current?.entryId !== scan.entryId) return scanOf(scan.frame, outcome.value, scan);
    const next = scanOf(current.frame, outcome.value, current);
    void this.rememberScan(tabId, next);
    return next;
  }

  /** The code on the clipboard, through Lockra (which clears it in time). */
  private async copyScanned(scan: Scan, facts: TrustedFrame): Promise<string> {
    const next = await this.scannedCode(scan, facts, true);
    return typeof next === "string" ? next : "done";
  }

  /** The code into `facts`' frame, which the user asked for: its code field, or the field that
   *  has the focus. `filled`, `done` (the card says the page has no field for it), or why not. */
  private async fillScanned(scan: Scan, facts: TrustedFrame): Promise<string> {
    // With activeTab alone, the content script is not in the frame yet.
    await this.inject(facts);
    const next = await this.scannedCode(scan, facts, false);
    if (typeof next === "string") return next;
    if (next.fill) {
      const answer = await this.send(facts, {
        kind: "fill.otp",
        code: next.code,
        submit: false,
        focused: true,
      }).catch(() => undefined);
      if (filledParts(answer).code) return "filled";
    }
    const current = this.scanIn(scan.frame.tabId);
    if (current?.entryId === scan.entryId)
      void this.rememberScan(scan.frame.tabId, { ...current, missing: true });
    return "done";
  }

  /** The account linked to the site's login without a code, which Lockra offered. */
  private async linkScanned(scan: Scan, facts: TrustedFrame): Promise<string> {
    const link = scan.link;
    if (!link || scan.linked !== undefined) return "not_found";
    const outcome = await this.connection.request({
      op: "link_scanned",
      entry_id: scan.entryId,
      item_id: link.itemId,
      ...facts.facts,
    });
    if (!outcome.ok) return outcome.error;
    const current = this.scanIn(scan.frame.tabId);
    if (current?.entryId === scan.entryId)
      void this.rememberScan(scan.frame.tabId, { ...current, linked: link.title });
    return "done";
  }

  /** A button of the scan's card in the page: its page as it is, still the document it showed
   *  in. A refusal shows in the card; a code that went in closes it. */
  private async cardAction(frame: InlineFrame, action: InlineAction): Promise<void> {
    if (action.type !== "copy" && action.type !== "fill" && action.type !== "link_code") return;
    const scan = this.scanIn(frame.frame.tabId);
    const facts = scan ? await this.refreshed(frame) : null;
    if (!scan || !facts) {
      await this.close(frame);
      return;
    }
    const outcome =
      action.type === "copy"
        ? await this.copyScanned(scan, facts)
        : action.type === "fill"
          ? await this.fillScanned(scan, facts)
          : await this.linkScanned(scan, facts);
    if (outcome === "filled") {
      await this.close(frame);
      return;
    }
    if (outcome !== "done" && frame.view.view === "scanned")
      this.show(frame, { ...frame.view, error: outcome });
  }

  /** The popup's scan button: the tab it opened on, the card in the popup (none in the page). */
  private async popupScan(port: Port, context: PopupContext): Promise<void> {
    context.tab ??= await this.activeTab();
    const tab = context.tab;
    const tabId = tab?.id;
    if (!tab || tabId === undefined) {
      this.postEvent(port, scanResult("capture_failed"));
      return;
    }
    const record = await this.scan(tab);
    await this.rememberScan(tabId, record);
    this.postEvent(port, scanResult("failed" in record ? record.failed : "done"));
  }

  /** A button of the scan's card in the popup. A fill goes to the frame the popup picked as it
   *  opened (the page itself where it picked none), as it is now; the code and the link name the
   *  tab's page. */
  private async popupScanned(
    port: Port,
    context: PopupContext,
    action: "copy" | "fill" | "link",
  ): Promise<void> {
    const scan = this.scanIn(context.tab?.id);
    if (!scan) return this.postEvent(port, scanResult("not_found"));
    const picked = action === "fill" ? await this.popupFrame(context) : null;
    if (picked === "navigated") return this.postEvent(port, scanResult("navigated"));
    const facts = picked ?? (await this.topFrame(scan.frame.tabId));
    if (!facts) return this.postEvent(port, scanResult("navigated"));
    const outcome =
      action === "copy"
        ? await this.copyScanned(scan, facts)
        : action === "fill"
          ? await this.fillScanned(scan, facts)
          : await this.linkScanned(scan, facts);
    // A code that went in closes the popup, as a login's fill does.
    if (outcome === "filled")
      return this.postEvent(port, {
        kind: "result",
        action: "fill",
        itemId: scan.entryId,
        outcome: "done",
        part: "totp",
      });
    this.postEvent(port, scanResult(outcome));
  }

  /** What the popup shows of its tab's scan. */
  private scannedState(tabId: number | undefined): ScannedView | { failed: string } | null {
    if (tabId === undefined) return null;
    const record = this.memory.scanned(tabId);
    if (!record) return null;
    return "failed" in record ? { failed: record.failed } : scannedView(record);
  }

  // ---- the popup and the options page --------------------------------------------------------

  private pageConnected(port: Port, page: "popup" | "options"): void {
    const context: PopupContext = { tab: null, frame: null, site: null };
    if (page === "popup") this.popups.set(port, context);
    else this.options.add(port);
    port.onMessage.addListener((raw) => void this.page(port, context, raw));
    port.onDisconnect.addListener(() => {
      this.popups.delete(port);
      this.options.delete(port);
      void this.checkUpdate(false);
    });
    // A copy Lockra put in its folder meanwhile shows as the page opens, and takes over once it
    // closes.
    void this.checkUpdate(true);
  }

  private async page(port: Port, context: PopupContext, raw: unknown): Promise<void> {
    const message = popupMessage(raw);
    if (!message) return;
    await this.pageRequest(port, context, message);
  }

  private async pageRequest(
    port: Port,
    context: PopupContext,
    message: PopupRequest,
  ): Promise<void> {
    const connection = this.connection;
    switch (message.kind) {
      case "hello": {
        connection.ensure();
        await this.readShortcut();
        context.tab = await this.activeTab();
        const snapshot = (
          await this.api.storage.session.get(SNAPSHOT).catch((): Record<string, unknown> => ({}))
        )[SNAPSHOT];
        if (isSnapshot(snapshot) && snapshot.url === context.tab?.url) context.site = snapshot.site;
        await this.post(port, context);
        if (connection.view.session === "open") {
          await this.refreshSite(port, context);
          await this.scanLooked(context.tab?.id);
        }
        return;
      }
      case "pair":
        await connection.pair().catch(() => undefined);
        return this.post(port, context);
      case "pair.cancel":
        connection.cancelPairing();
        return;
      case "unlock":
        this.unlockAsked = await connection.unlock();
        return this.postAll();
      case "start":
        connection.startApp(message.show);
        return;
      case "retry":
        connection.ensure();
        return;
      case "search": {
        context.tab ??= await this.activeTab();
        const outcome = await connection.request({
          op: "search",
          text: message.text,
          top_url: context.tab?.url ?? "",
        });
        this.postEvent(
          port,
          outcome.ok
            ? { kind: "search", text: message.text, items: outcome.value.items, error: null }
            : { kind: "search", text: message.text, items: [], error: outcome.error },
        );
        return;
      }
      case "fill":
        return this.popupFill(port, context, message.itemId, message.allowHttp);
      case "fill_code":
        return this.popupFillCode(port, context, message.itemId);
      case "delete":
        return this.popupDelete(port, context, message.itemId);
      case "site_matching":
        return this.popupSiteMatching(port, context, message.host);
      case "copy": {
        const outcome = await connection.request({
          op: "copy",
          item_id: message.itemId,
          part: message.part,
        });
        this.postEvent(port, {
          kind: "result",
          action: "copy",
          itemId: message.itemId,
          outcome: outcome.ok ? "done" : outcome.error,
          part: message.part.type,
        });
        return;
      }
      case "access.changed":
        return this.syncAccess(true);
      case "unpair":
        await connection.forget();
        return this.postAll();
      case "extensions":
        if (TARGET === "chromium")
          await this.api.tabs
            .create({ url: `chrome://extensions/?id=${this.api.runtime.id}` })
            .catch(() => undefined);
        return;
      case "scan":
        return this.popupScan(port, context);
      case "scanned.copy":
        return this.popupScanned(port, context, "copy");
      case "scanned.fill":
        return this.popupScanned(port, context, "fill");
      case "scanned.link":
        return this.popupScanned(port, context, "link");
    }
  }

  private async activeTab(): Promise<Tab | null> {
    return (
      (await this.api.tabs.query({ active: true, currentWindow: true }).catch(() => []))[0] ?? null
    );
  }

  /** The current tab's matches, for the frame a fill from the popup goes to. */
  private async refreshSite(port: Port, context: PopupContext): Promise<void> {
    const tab = context.tab;
    if (!tab?.url || !webUrl(tab.url)) {
      context.site = {
        site: tab?.url ? hostOf(tab.url) : "",
        items: [],
        fillable: false,
        neverFill: false,
        crossOrigin: false,
      };
      return this.post(port, context);
    }
    const frame = await this.pickFrame(tab);
    context.frame = frame;
    if (!frame) {
      context.site = {
        site: hostOf(tab.url),
        items: [],
        fillable: false,
        neverFill: false,
        crossOrigin: false,
      };
      return this.post(port, context);
    }
    const answer = await this.query(frame);
    if (!answer) return this.post(port, context);
    context.site = {
      site: answer.site,
      items: answer.items,
      fillable: true,
      neverFill: answer.never_fill,
      crossOrigin: answer.cross_origin,
      host: hostOf(frame.facts.frame_url),
      hostMatching: answer.host_matching,
    };
    await this.api.storage.session
      .set({ [SNAPSHOT]: { url: tab.url, site: context.site } })
      .catch(() => undefined);
    await this.post(port, context);
  }

  /** The frame a request from the popup is about, as it is now: the one its matches came from. */
  private async popupFrame(context: PopupContext): Promise<TrustedFrame | "navigated" | null> {
    const picked = context.frame;
    if (!picked || !context.tab) return null;
    const facts = await factsForFrame(
      {
        tabId: picked.tabId,
        frameId: picked.frameId,
        tabUrl: context.tab.url,
        ...(picked.documentId
          ? { documentId: picked.documentId }
          : { url: picked.facts.frame_url }),
      },
      this.framesOf,
    );
    return "error" in facts ? "navigated" : facts;
  }

  private async popupFill(
    port: Port,
    context: PopupContext,
    itemId: string,
    allowHttp: boolean,
  ): Promise<void> {
    const result = (outcome: string) =>
      this.postEvent(port, { kind: "result", action: "fill", itemId, outcome });
    const item = context.site?.items.find((i) => i.item_id === itemId);
    if (!item) return result("not_found");
    if (item.downgrade && !allowHttp) return result("http_downgrade");
    const facts = await this.popupFrame(context);
    if (facts === null) return result("not_found");
    if (facts === "navigated") return result("navigated");
    await this.inject(facts);
    if (item.protection !== "fill") result("waiting");
    const outcome = await this.connection.request({
      op: "fill",
      item_id: itemId,
      ...facts.facts,
      trigger: "popup",
      allow_http: allowHttp,
    });
    if (!outcome.ok) return result(outcome.error);
    await this.deliver(facts, outcome.value);
    result("done");
  }

  /** The login's code into the page, which the user asked for: its code field, or the field that
   *  has the focus where Lockra cannot tell one. */
  private async popupFillCode(port: Port, context: PopupContext, itemId: string): Promise<void> {
    const result = (outcome: string) =>
      this.postEvent(port, { kind: "result", action: "fill", itemId, outcome, part: "totp" });
    const item = context.site?.items.find((i) => i.item_id === itemId);
    if (!item?.has_totp) return result("not_found");
    const facts = await this.popupFrame(context);
    if (facts === null) return result("not_found");
    if (facts === "navigated") return result("navigated");
    await this.inject(facts);
    const outcome = await this.connection.request({
      op: "otp",
      item_id: itemId,
      ...facts.facts,
      trigger: "popup",
    });
    if (!outcome.ok) return result(outcome.error);
    const answer = await this.send(facts, {
      kind: "fill.otp",
      code: outcome.value.code,
      submit: outcome.value.submit,
      focused: true,
    }).catch(() => undefined);
    const filled =
      typeof answer === "object" && answer !== null && "code" in answer && answer.code === true;
    // The code the tab's fill would have brought next: its step has had it (the app says so too).
    if (filled) this.memory.codeGiven(facts.tabId);
    result(filled ? "done" : "no_code_field");
  }

  /** Delete the login, which the user agreed to in the popup; the page's matches come again. */
  private async popupDelete(port: Port, context: PopupContext, itemId: string): Promise<void> {
    const result = (outcome: string) =>
      this.postEvent(port, { kind: "result", action: "delete", itemId, outcome });
    const item = context.site?.items.find((i) => i.item_id === itemId);
    if (!item) return result("not_found");
    const facts = await this.popupFrame(context);
    if (facts === null) return result("not_found");
    if (facts === "navigated") return result("navigated");
    if (item.protection !== "fill") result("waiting");
    const outcome = await this.connection.request({
      op: "delete",
      item_id: itemId,
      ...facts.facts,
    });
    result(outcome.ok ? "done" : outcome.error);
    if (outcome.ok) await this.refreshSite(port, context);
  }

  /** The page's site matches by full host, or by its registrable domain (the popup's switch): Lockra
   *  keeps it as the site's rule, and the page's matches come again, the switch as Lockra has it
   *  (a refusal leaves it as it was). */
  private async popupSiteMatching(port: Port, context: PopupContext, host: boolean): Promise<void> {
    const facts = await this.popupFrame(context);
    if (facts !== null && facts !== "navigated")
      await this.connection.request({ op: "site_matching", ...facts.facts, host });
    await this.refreshSite(port, context);
  }

  private screen(view: ConnectionView): Screen {
    switch (view.link) {
      case "connecting":
        return "loading";
      case "no_host":
        return "no_host";
      case "not_running":
        return "not_running";
      case "incompatible":
        return view.incompatible === "app" ? "update_app" : "update_extension";
      case "ready":
        break;
    }
    if (view.app?.state === "no_vault") return "no_vault";
    if (view.app?.state !== "unlocked") return "locked";
    if (view.pairing.stage === "handshake" || view.pairing.stage === "waiting") return "pairing";
    if (!view.paired) return "unpaired";
    return view.session === "open" ? "ready" : "loading";
  }

  private async state(context: PopupContext | null): Promise<PopupState> {
    const view = this.connection.view;
    const record = await this.connection.pairingRecord().catch(() => null);
    const pairing =
      view.pairing.stage === "waiting"
        ? { code: view.pairing.code, expiresAt: view.pairing.expiresAt }
        : null;
    return {
      screen: this.screen(view),
      starting: view.starting,
      appVersion: view.app?.version ?? null,
      extensionVersion: this.deps.extensionVersion,
      pairing,
      pairingFailed: view.pairing.stage === "failed" ? view.pairing.reason : null,
      pageAccess: this.access,
      site: context?.site ?? null,
      policy: this.policy,
      paused: this.paused,
      shortcut: this.shortcut,
      unlockAsked: this.unlockAsked && view.app?.state === "locked",
      pairedAt: record?.paired_at ?? null,
      update: this.deps.update.note(view.app?.version ?? null),
      build: LOCKRA_BUILD,
      scanQr: this.scanQr,
      scanned: this.scannedState(context?.tab?.id),
    };
  }

  private async post(port: Port, context: PopupContext | null): Promise<void> {
    this.postEvent(port, { kind: "state", state: await this.state(context) });
  }

  private postEvent(port: Port, event: PopupEvent): void {
    try {
      port.postMessage(event);
    } catch {
      this.popups.delete(port);
      this.options.delete(port);
    }
  }

  private async postAll(): Promise<void> {
    await Promise.all([
      ...[...this.popups].map(([port, context]) => this.post(port, context)),
      ...[...this.options].map((port) => this.post(port, null)),
    ]);
  }

  private onView(view: ConnectionView): void {
    const opened = view.session === "open" && this.lastSession !== "open";
    this.lastSession = view.session;
    // A new version of Lockra, or Lockra back after it was gone: an install of the same version
    // starts it again with another copy in the folder (written before it listens), so the folder
    // is read again either way.
    const appVersion = view.app?.version ?? null;
    if (appVersion !== this.lastAppVersion) {
      this.lastAppVersion = appVersion;
      if (appVersion !== null) void this.checkUpdate(true);
    }
    if (view.app?.state !== "locked") this.unlockAsked = false;
    void this.postAll();
    if (opened) void this.sessionOpened();
  }

  private async sessionOpened(): Promise<void> {
    await this.readStatus();
    await Promise.all([
      ...[...this.popups].map(([port, context]) => this.refreshSite(port, context)),
      ...[...this.options].map((port) => this.post(port, null)),
    ]);
  }

  /** Lockra's policy, whether it paused the extension, whether it scans. */
  private async readStatus(): Promise<void> {
    const status = await this.connection.request({ op: "status" });
    if (!status.ok) return;
    this.policy = status.value.policy;
    this.paused = status.value.paused;
    this.scanQr = status.value.scan_qr;
  }

  private async locked(): Promise<void> {
    this.memory.clear();
    for (const timer of this.scanTimers.values()) this.deps.clock.clearTimeout(timer);
    this.scanTimers.clear();
    await Promise.all(this.frames.all().map((frame) => this.close(frame)));
    for (const context of this.popups.values()) {
      context.site = null;
      context.frame = null;
    }
    await this.api.storage.session.remove(SNAPSHOT).catch(() => undefined);
  }

  /** The folder Lockra keeps the extension in, read again with `refresh` (as the background
   *  starts, at each new version of Lockra, as a page opens), then a reload when another version
   *  waits there and nothing is open: no page, no connected inline frame. A page or an inline
   *  frame closing asks again; a request or a pairing under way puts it off for a moment. */
  private async checkUpdate(refresh: boolean): Promise<void> {
    const update = this.deps.update;
    if (refresh) {
      await update.refresh();
      await this.postAll();
    }
    const open =
      this.popups.size > 0 ||
      this.options.size > 0 ||
      this.frames.all().some((frame) => frame.port !== null);
    if (await update.reloadIfIdle(open || this.connection.busy)) return;
    this.deps.clock.clearTimeout(this.updateTimer);
    if (update.waiting && !open) {
      this.updateTimer = this.deps.clock.setTimeout(
        () => void this.checkUpdate(false),
        UPDATE_RETRY_MS,
      );
    }
  }

  /** Register or unregister the content script to match the site access; `pages`: with it, put it
   *  in the pages open now as well, which the browser leaves without it (they loaded before the
   *  access was granted, or with the copy of the extension before this one). One sync after the
   *  other: two at once (the start's and an update's) would both register it, and one would fail. */
  private syncAccess(refresh: boolean, pages = false): Promise<void> {
    const sync = this.accessSynced.then(() => this.syncAccessNow(refresh, pages));
    this.accessSynced = sync.catch(() => undefined);
    return sync;
  }

  private async syncAccessNow(refresh: boolean, pages: boolean): Promise<void> {
    let access: boolean;
    try {
      access = await syncContentScript(this.api);
    } catch {
      return;
    }
    const changed = access !== this.access;
    this.access = access;
    if (changed && refresh) this.connection.refreshHello();
    if (access && pages) void this.injectOpenPages();
    if (changed) await this.postAll();
  }

  /** The content script in every frame of the pages open now. A frame that runs it keeps the one it
   *  has (main.ts); a tab the browser refuses it (an error page, one it discarded) does without. */
  private async injectOpenPages(): Promise<void> {
    const tabs = await this.api.tabs.query({}).catch((): Tab[] => []);
    await Promise.all(
      tabs.map(async ({ id, url }) => {
        if (id === undefined || !webUrl(url)) return;
        this.injected.set(id, this.deps.clock.now());
        await this.api.scripting
          .executeScript({ target: { tabId: id, allFrames: true }, files: ["content.js"] })
          .catch(() => this.injected.delete(id));
      }),
    );
  }

  /** Whether the page whose start this is got the content script from `injectOpenPages` moments
   *  ago, rather than loading: once per injection. */
  private tookInjection(tabId: number): boolean {
    const at = this.injected.get(tabId);
    this.injected.delete(tabId);
    return at !== undefined && this.deps.clock.now() - at < INJECTED_MS;
  }

  private async readShortcut(): Promise<void> {
    const commands = await this.api.commands.getAll().catch(() => []);
    this.shortcut = commands.find((c) => c.name === FILL_COMMAND)?.shortcut ?? "";
  }
}

/** How a scan, or a request of its card, ended (no item: `itemId` empty). */
function scanResult(outcome: string): PopupEvent {
  return { kind: "result", action: "scan", itemId: "", outcome };
}

/** The content script's answer to `menu.open`; an older one answers nothing. */
function isMenuAnswer(value: unknown): value is MenuAnswer {
  return (
    typeof value === "object" &&
    value !== null &&
    "opened" in value &&
    typeof value.opened === "boolean"
  );
}

function isSnapshot(value: unknown): value is { url: string; site: SiteView } {
  return (
    typeof value === "object" &&
    value !== null &&
    "url" in value &&
    typeof value.url === "string" &&
    "site" in value &&
    typeof value.site === "object" &&
    value.site !== null
  );
}

/** What a content script says a fill put in; nothing when it says something else. */
function filledParts(answer: unknown): { filled: number; password: boolean; code: boolean } {
  if (typeof answer !== "object" || answer === null)
    return { filled: 0, password: false, code: false };
  const filled = "filled" in answer && typeof answer.filled === "number" ? answer.filled : 0;
  const password = "password" in answer && answer.password === true;
  const code = "code" in answer && answer.code === true;
  return { filled, password, code };
}
