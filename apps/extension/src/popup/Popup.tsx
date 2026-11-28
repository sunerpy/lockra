// The toolbar popup (boards 30–32): 360 × 540 in every state, following the browser's light or dark
// scheme. It shows what the background says (the connection to Lockra, the current site's logins)
// and asks it to act; it holds no password: a fill goes from Lockra to the page through the
// background, a copy is Lockra's (which clears the clipboard in time). The one code it shows is
// that of the account of a QR code just scanned in this tab, which Lockra gives for minutes.
import {
  Button,
  Card,
  Icon,
  IconButton,
  type IconName,
  Input,
  Keycap,
  Keycaps,
  Lamp,
  type LampTone,
  Logo,
  Menu,
  OtpCode,
  Toggle,
  cx,
} from "@lockra/ui";
import { type KeyboardEvent, type ReactNode, useEffect, useRef, useState } from "react";
import type { ItemSummary } from "../protocol/schemas";
import type { PopupRequest, PopupState, ScannedView, Screen } from "../shared/messages";
import { Avatar } from "../shared/Avatar";
import { refusalText, scanText } from "../shared/refusal";
import { useText } from "../shared/text";
import { StaleNote, staleBackground } from "../shared/StaleNote";
import { UpdateNote } from "../shared/UpdateNote";
import type { PageClient } from "./client";
import { type Page, type Results, usePage } from "./usePage";

const LAMP: Record<Screen, LampTone> = {
  loading: "idle",
  no_host: "off",
  not_running: "off",
  update_app: "warn",
  update_extension: "warn",
  no_vault: "off",
  locked: "idle",
  unpaired: "off",
  pairing: "warn",
  ready: "ok",
};

export function Popup({ client, now = Date.now }: { client: PageClient; now?: () => number }) {
  const page = usePage(client);
  const t = useText();
  const state = page.state;
  const screen = state?.screen ?? "loading";
  const label = {
    loading: t("state.connecting"),
    no_host: t("state.unpaired"),
    not_running: t("state.notRunning"),
    update_app: t("state.incompatible"),
    update_extension: t("state.incompatible"),
    no_vault: t("state.noVault"),
    locked: t("state.locked"),
    unpaired: t("state.unpaired"),
    pairing: t("state.pairing"),
    ready: t("state.unlocked"),
  }[screen];
  const paired = screen === "ready" || screen === "locked";
  const hint = !state?.shortcut
    ? t("popup.footerNoShortcut")
    : paired
      ? t("popup.footerFill")
      : t("popup.footerPair");
  return (
    <div className="app-canvas flex h-[540px] w-[360px] flex-col overflow-hidden text-fg">
      <header className="flex h-[52px] shrink-0 items-center gap-2.5 px-4">
        <Logo size={24} />
        <span className="text-[15px] font-semibold">Lockra</span>
        <span className="flex-1" />
        <Lamp tone={LAMP[screen]} />
        <span className="text-[12px] text-fg-muted" data-testid="popup-state">
          {label}
        </span>
        <IconButton
          icon="settings"
          label={t("popup.settings")}
          size={28}
          onClick={() => client.openOptions()}
        />
      </header>
      {staleBackground(state) ? (
        <StaleNote onReload={client.reload} className="mx-4 mb-1" />
      ) : state?.update ? (
        <UpdateNote state={state} target={client.target} className="mx-4 mb-1" />
      ) : null}
      <main className="flex min-h-0 flex-1 flex-col overflow-y-auto px-4 pt-2 pb-3">
        <Body page={page} client={client} now={now} />
      </main>
      <footer className="flex h-11 shrink-0 items-center gap-2 border-t border-border px-4">
        {state?.shortcut ? <Keycaps keys={state.shortcut} /> : null}
        {/* The board's longer hint ran into 「打开 Lockra」: shorter now, and cut with an ellipsis. */}
        <span className="min-w-0 flex-1 truncate text-[11px] text-fg-subtle" title={hint}>
          {hint}
        </span>
        <Button variant="text" size="sm" onClick={() => page.send({ kind: "start", show: true })}>
          {t("popup.openLockra")}
        </Button>
      </footer>
    </div>
  );
}

function Body({ page, client, now }: { page: Page; client: PageClient; now: () => number }) {
  const t = useText();
  const state = page.state;
  if (!state || state.screen === "loading") {
    return <p className="m-auto text-[13px] text-fg-muted">{t("popup.loading")}</p>;
  }
  const send = page.send;
  switch (state.screen) {
    case "ready":
      return <Ready page={page} state={state} client={client} now={now} />;
    case "unpaired":
      return <Unpaired state={state} onConnect={() => send({ kind: "pair" })} />;
    case "pairing":
      return <Pairing state={state} now={now} onCancel={() => send({ kind: "pair.cancel" })} />;
    case "locked":
      return (
        <Centered
          icon="lock"
          title={t("locked.title")}
          body={
            state.site?.site ? t("locked.body", { site: state.site.site }) : t("locked.bodyNoSite")
          }
          action={
            <Button
              variant="primary"
              size="lg"
              icon="unlock"
              onClick={() => send({ kind: "unlock" })}>
              {t("locked.unlock")}
            </Button>
          }
          note={state.unlockAsked ? t("locked.asked") : t("locked.note")}
        />
      );
    case "not_running":
      return (
        <Centered
          icon="power"
          title={t("notRunning.title")}
          body={t("notRunning.body")}
          action={
            <Button
              variant="primary"
              size="lg"
              icon="power"
              loading={state.starting}
              onClick={() => send({ kind: "start", show: false })}>
              {state.starting ? t("notRunning.starting") : t("notRunning.start")}
            </Button>
          }
          note={t("notRunning.note")}
        />
      );
    case "no_host":
      return (
        <Centered
          icon="browser"
          title={t("noHost.title")}
          body={t("noHost.body")}
          action={
            <Button
              variant="primary"
              size="lg"
              icon="refresh"
              onClick={() => send({ kind: "retry" })}>
              {t("noHost.retry")}
            </Button>
          }
        />
      );
    case "no_vault":
      return (
        <Centered
          icon="lock"
          title={t("noVault.title")}
          body={t("noVault.body")}
          action={
            <Button variant="primary" size="lg" onClick={() => send({ kind: "start", show: true })}>
              {t("popup.openLockra")}
            </Button>
          }
        />
      );
    case "update_app":
      return (
        <Centered
          icon="refresh"
          title={t("updateApp.title")}
          body={t("updateApp.body", {
            extension: state.extensionVersion,
            app: state.appVersion ?? "?",
          })}
          action={
            <Button variant="primary" size="lg" onClick={() => send({ kind: "start", show: true })}>
              {t("popup.openLockra")}
            </Button>
          }
          note={t("updateApp.note")}
        />
      );
    case "update_extension":
      return (
        <Centered
          icon="puzzle"
          title={t("updateExtension.title")}
          body={t("updateExtension.body", {
            extension: state.extensionVersion,
            app: state.appVersion ?? "?",
          })}
          action={
            // Firefox opens no about:addons for an extension: its note says where to go.
            client.target === "chromium" ? (
              <Button variant="primary" size="lg" onClick={() => send({ kind: "extensions" })}>
                {t("updateExtension.open")}
              </Button>
            ) : null
          }
          note={
            client.target === "chromium"
              ? t("updateExtension.note")
              : t("updateExtension.noteFirefox")
          }
        />
      );
  }
}

/** A state in the middle: an icon on the theme's card, a title, a line, an action, a note. */
function Centered({
  icon,
  title,
  body,
  action,
  note,
}: {
  icon: IconName;
  title: string;
  body: string;
  action?: ReactNode;
  note?: string;
}) {
  return (
    <div className="flex flex-1 flex-col items-center justify-center gap-3.5 px-2 text-center">
      <span className="flex size-14 items-center justify-center rounded-[18px] bg-surface text-fg-muted hairline panel">
        <Icon name={icon} size={24} />
      </span>
      <div className="flex flex-col gap-2">
        <h1 className="text-[17px] font-semibold">{title}</h1>
        <p className="text-[13px] leading-5 text-fg-muted">{body}</p>
      </div>
      {action}
      {note ? <p className="text-[12px] leading-normal text-fg-subtle">{note}</p> : null}
    </div>
  );
}

function Unpaired({ state, onConnect }: { state: PopupState; onConnect: () => void }) {
  const t = useText();
  const steps = [t("unpaired.step1"), t("unpaired.step2"), t("unpaired.step3")];
  return (
    <div className="flex flex-col gap-3.5 pt-4">
      <h1 className="text-[20px] font-semibold">{t("unpaired.title")}</h1>
      <p className="text-[13px] leading-5 text-fg-muted">{t("unpaired.body")}</p>
      <ol className="flex flex-col gap-2.5">
        {steps.map((step, index) => (
          <li key={step} className="flex gap-3 text-[13px] leading-5">
            <span className="mono flex size-6 shrink-0 items-center justify-center rounded-full border border-border bg-inset text-[11px] text-fg-muted">
              {index + 1}
            </span>
            <span className="pt-0.5">{step}</span>
          </li>
        ))}
      </ol>
      {state.pairingFailed ? (
        <p role="alert" className="text-[12px] text-danger">
          {t("unpaired.failed", {
            reason:
              state.pairingFailed === "ended"
                ? t("refusal.ended")
                : refusalText(t, state.pairingFailed),
          })}
        </p>
      ) : null}
      <Button variant="primary" size="lg" className="w-full" onClick={onConnect}>
        {t("unpaired.connect")}
      </Button>
    </div>
  );
}

function useNow(now: () => number): number {
  const [time, setTime] = useState(now);
  useEffect(() => {
    const timer = setInterval(() => setTime(now()), 1_000);
    return () => clearInterval(timer);
  }, [now]);
  return time;
}

function Pairing({
  state,
  now,
  onCancel,
}: {
  state: PopupState;
  now: () => number;
  onCancel: () => void;
}) {
  const t = useText();
  const time = useNow(now);
  const code = state.pairing?.code ?? null;
  const expiresAt = state.pairing?.expiresAt ?? null;
  const left = expiresAt === null ? null : Math.max(0, Math.ceil((expiresAt - time) / 1_000));
  return (
    <div className="flex flex-col gap-3.5 pt-4">
      <h1 className="text-[20px] font-semibold">{t("pairing.title")}</h1>
      <p className="text-[13px] leading-5 text-fg-muted">{t("pairing.body")}</p>
      <Card padding="none" className="flex flex-col items-center gap-3 py-5">
        <span
          className="mono text-[40px] leading-tight font-semibold tracking-[3px]"
          data-testid="pairing-code"
          aria-label={code ? Array.from(code).join(" ") : undefined}>
          {code ? `${code.slice(0, 3)} ${code.slice(3)}` : "··· ···"}
        </span>
        <span className="flex items-center gap-2 text-[12px] text-fg-muted">
          {left === null ? t("pairing.waiting") : <Ring fraction={left / 120} />}
          {left === null ? null : t("pairing.expires", { n: left })}
        </span>
      </Card>
      <p className="text-[12px] text-fg-subtle">{t("pairing.mismatch")}</p>
      <Button size="lg" className="w-full" onClick={onCancel}>
        {t("pairing.cancel")}
      </Button>
    </div>
  );
}

/** The request's time left, as a ring in the theme's meter colour. */
function Ring({ fraction }: { fraction: number }) {
  const radius = 6;
  const length = 2 * Math.PI * radius;
  return (
    <svg width={14} height={14} viewBox="0 0 14 14" aria-hidden>
      <circle
        cx={7}
        cy={7}
        r={radius}
        fill="none"
        strokeWidth={2}
        className="stroke-[var(--track)]"
      />
      <circle
        cx={7}
        cy={7}
        r={radius}
        fill="none"
        strokeWidth={2}
        strokeLinecap="round"
        strokeDasharray={length}
        strokeDashoffset={length * (1 - Math.min(1, Math.max(0, fraction)))}
        transform="rotate(-90 7 7)"
        className="stroke-[var(--meter)]"
      />
    </svg>
  );
}

// ---- the current site --------------------------------------------------------------------------

function Ready({
  page,
  state,
  client,
  now: clock,
}: {
  page: Page;
  state: PopupState;
  client: PageClient;
  now: () => number;
}) {
  const t = useText();
  const [text, setText] = useState("");
  const [active, setActive] = useState(0);
  /** The fills whose http warning the user answered (filled anyway, or cancelled). */
  const [answered, setAnswered] = useState<ReadonlySet<string>>(new Set());
  const [denied, setDenied] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const { send, results } = page;
  const site = state.site;
  // A scan's outcome, or that of a request of its card (no item: the empty key).
  const scanOutcome = results[""]?.action === "scan" ? results[""] : undefined;
  /** The outcome there was as a scan was asked for (null: none asked): it scans until another
   *  comes. */
  const [scannedFrom, setScannedFrom] = useState<Results[string] | undefined | null>(null);
  const scanning = scannedFrom !== null && scanOutcome === scannedFrom;
  /** What the popup last asked of the scan: the scan itself, or a button of its card. */
  const [asked, setAsked] = useState<"scan" | "card">("scan");
  const card = (request: PopupRequest) => {
    setAsked("card");
    send(request);
  };
  // A scan that got nothing says so once: the tab's scan in the state tells it already.
  const failedScan = state.scanned && "failed" in state.scanned ? state.scanned.failed : null;
  const scanError =
    scanOutcome &&
    scanOutcome.outcome !== "done" &&
    !(asked === "scan" && failedScan === scanOutcome.outcome)
      ? scanOutcome.outcome
      : null;
  const searching = text.trim() !== "";
  const items = searching
    ? page.search?.text === text
      ? page.search.items
      : []
    : (site?.items ?? []);

  useEffect(() => {
    if (!searching) return;
    const timer = setTimeout(() => send({ kind: "search", text }), 150);
    return () => clearTimeout(timer);
  }, [searching, text, send]);

  // A fill that went through closes the popup.
  useEffect(() => {
    if (Object.values(results).some((r) => r.action === "fill" && r.outcome === "done"))
      client.close();
  }, [results, client]);
  // One that met an http page asks first.
  const httpId = Object.entries(results).find(
    ([id, r]) => r.action === "fill" && r.outcome === "http_downgrade" && !answered.has(id),
  )?.[0];
  const http = httpId ? (site?.items.find((i) => i.item_id === httpId) ?? null) : null;
  const answer = (item: ItemSummary) => setAnswered((now) => new Set([...now, item.item_id]));

  const fill = (item: ItemSummary, allowHttp = false) => {
    if (allowHttp) answer(item);
    send({ kind: "fill", itemId: item.item_id, allowHttp });
  };
  const copy = (item: ItemSummary, part: "username" | "password" | "totp") =>
    send({ kind: "copy", itemId: item.item_id, part: { type: part } });
  const fillCode = (item: ItemSummary) => send({ kind: "fill_code", itemId: item.item_id });
  // The row whose deletion waits for the user's word.
  const [deleting, setDeleting] = useState<string | null>(null);
  const remove = (item: ItemSummary) => {
    setDeleting(null);
    send({ kind: "delete", itemId: item.item_id });
  };

  const onKey = (event: KeyboardEvent<HTMLDivElement>) => {
    const target = event.target;
    const typing = target instanceof HTMLInputElement;
    if (event.key === "/" && !typing) {
      event.preventDefault();
      box.current?.querySelector<HTMLInputElement>('input[type="search"]')?.focus();
      return;
    }
    if (items.length === 0) return;
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      const step = event.key === "ArrowDown" ? 1 : -1;
      setActive((now) => (now + step + items.length) % items.length);
    } else if (event.key === "Enter") {
      const item = items[Math.min(active, items.length - 1)];
      if (!item) return;
      event.preventDefault();
      if (item.matches && site?.fillable) fill(item);
      else copy(item, "password");
    }
  };

  const grant = () => {
    // In the click: the browser asks only from a user's action.
    void client.requestAccess().then((granted) => {
      if (granted) send({ kind: "access.changed" });
      else setDenied(true);
    });
  };

  return (
    <div ref={box} className="flex min-h-0 flex-col gap-3.5" onKeyDown={onKey}>
      {state.pageAccess ? null : (
        <div className="flex gap-3 rounded-10 bg-surface px-4 py-3 hairline panel" role="status">
          <Icon name="puzzle" size={16} className="mt-0.5 shrink-0 text-accent-text" />
          <div className="flex min-w-0 flex-col gap-2">
            <p className="text-[13px] font-medium">{t("access.title")}</p>
            <p className="text-[12px] leading-5 text-fg-muted">
              {denied ? t("access.denied") : t("access.body")}
            </p>
            <Button variant="primary" size="sm" className="self-start" onClick={grant}>
              {t("access.grant")}
            </Button>
          </div>
        </div>
      )}
      {state.paused ? (
        <p role="alert" className="text-[12px] leading-5 text-danger">
          {t("popup.paused")}
        </p>
      ) : null}
      <Input
        type="search"
        size="lg"
        pill
        icon="search"
        keys={searching ? undefined : "/"}
        placeholder={t("popup.searchPlaceholder")}
        aria-label={t("popup.searchPlaceholder")}
        value={text}
        onChange={(event) => {
          setText(event.target.value);
          setActive(0);
        }}
      />
      {state.scanQr === true && site?.fillable ? (
        <Button
          size="sm"
          icon="scan"
          className="self-start"
          loading={scanning}
          onClick={() => {
            setScannedFrom(scanOutcome);
            setAsked("scan");
            send({ kind: "scan" });
          }}>
          {scanning ? t("popup.scanning") : t("popup.scan")}
        </Button>
      ) : null}
      {state.scanned && "failed" in state.scanned ? (
        <p role="alert" className="text-[12px] leading-5 text-danger" data-testid="scan-failed">
          {scanText(t, state.scanned.failed)}
        </p>
      ) : state.scanned ? (
        <ScannedCard
          view={state.scanned}
          now={clock}
          onCopy={() => card({ kind: "scanned.copy" })}
          onFill={() => card({ kind: "scanned.fill" })}
          onLink={() => card({ kind: "scanned.link" })}
        />
      ) : null}
      {scanError ? (
        <p role="alert" className="text-[12px] leading-5 text-danger" data-testid="scan-error">
          {scanText(t, scanError, asked === "card")}
        </p>
      ) : null}
      {http ? (
        <HttpConfirm onFill={() => fill(http, true)} onCancel={() => answer(http)} />
      ) : searching ? (
        <SearchResults
          text={text}
          items={items}
          active={active}
          results={results}
          error={page.search?.text === text ? page.search.error : null}
          onFill={fill}
          onCopy={copy}
          fillable={site?.fillable ?? false}
        />
      ) : (
        <SiteMatches
          state={state}
          onMatching={(host) => send({ kind: "site_matching", host })}
          active={active}
          results={results}
          onFill={fill}
          onCopy={copy}
          onFillCode={fillCode}
          deleting={deleting}
          onAskDelete={(item) => setDeleting(item.item_id)}
          onDelete={remove}
          onCancelDelete={() => setDeleting(null)}
          onOpen={() => send({ kind: "start", show: true })}
        />
      )}
    </div>
  );
}

/** What is left of a code's window, 0..1, and its whole seconds (as @lockra/ui's CountdownRing,
 *  which wants the app's I18nProvider). */
function remaining(
  from: number,
  until: number,
  now: number,
): { fraction: number; seconds: number } {
  const span = Math.max(1, until - from);
  const left = Math.min(span, Math.max(0, until - now));
  return { fraction: left / span, seconds: Math.ceil(left / 1000) };
}

/** The account of the QR code scanned in this tab: its code and what is left of its window (none
 *  for a counter-based code), to copy, to fill into the page, and the site's login to link it to. */
function ScannedCard({
  view,
  now,
  onCopy,
  onFill,
  onLink,
}: {
  view: ScannedView;
  now: () => number;
  onCopy: () => void;
  onFill: () => void;
  onLink: () => void;
}) {
  const t = useText();
  const time = useNow(now);
  const left =
    view.validFrom !== null && view.validUntil !== null
      ? remaining(view.validFrom, view.validUntil, time)
      : null;
  const name = view.issuer || view.account;
  const note = view.missing
    ? t(view.copied ? "scan.missingCopied" : "scan.missing")
    : view.copied
      ? t("scan.copied")
      : null;
  return (
    <Card padding="none" className="flex flex-col gap-3 p-3.5" data-testid="scanned-card">
      <p className="flex items-center gap-2 text-[13px] font-semibold">
        <Icon name="scan" size={16} className="shrink-0 text-accent-text" />
        {t(view.added ? "scan.added" : "scan.existing")}
      </p>
      <div className="flex items-center gap-3">
        <Avatar name={name} fallback={view.account} size={36} />
        <div className="min-w-0 flex-1">
          <p className="truncate text-[14px] font-semibold" title={name}>
            {name}
          </p>
          {view.issuer && view.account ? (
            <p className="truncate text-[12px] text-fg-muted" title={view.account}>
              {view.account}
            </p>
          ) : null}
        </div>
      </div>
      <div className="flex items-center gap-3">
        <OtpCode code={view.code} size="md" className="min-w-0 flex-1" />
        {left ? (
          <span className="flex shrink-0 items-center gap-1.5 text-[12px] text-fg-muted">
            <span data-testid="scanned-ring" className="inline-flex">
              <Ring fraction={left.fraction} />
            </span>
            <span className="tabular-nums" data-testid="scanned-seconds">
              {t("scan.seconds", { n: left.seconds })}
            </span>
          </span>
        ) : (
          <span className="shrink-0 text-[12px] text-fg-subtle">{t("scan.counter")}</span>
        )}
      </div>
      <div className="flex flex-wrap gap-2">
        <Button size="sm" icon="copy" variant={view.fill ? "outline" : "primary"} onClick={onCopy}>
          {t("scan.copy")}
        </Button>
        {view.fill ? (
          <Button size="sm" icon="key" variant="primary" onClick={onFill}>
            {t("scan.fill")}
          </Button>
        ) : null}
      </div>
      {view.link ? (
        <div className="flex flex-col items-start gap-1.5 rounded-6 bg-inset px-2.5 py-2">
          <p className="text-[12px] leading-5 text-fg-muted">{t("scan.linkHint")}</p>
          <Button size="sm" icon="link" onClick={onLink}>
            {t("scan.link", { title: view.link.title })}
          </Button>
        </div>
      ) : null}
      {note ? (
        <p role="status" className="text-[12px] leading-5 text-fg-muted">
          {note}
        </p>
      ) : null}
      {view.linked === undefined ? null : (
        <p role="status" className="text-[12px] leading-5 text-fg-muted">
          {t("scan.linked", { title: view.linked })}
        </p>
      )}
    </Card>
  );
}

function HttpConfirm({ onFill, onCancel }: { onFill: () => void; onCancel: () => void }) {
  const t = useText();
  return (
    <div
      className="flex gap-3 rounded-10 bg-surface p-4 hairline panel"
      role="alertdialog"
      aria-label={t("http.title")}>
      <Icon name="alert" size={16} className="mt-0.5 shrink-0 text-warning" />
      <div className="flex min-w-0 flex-col gap-2">
        <p className="text-[13px] font-semibold">{t("http.title")}</p>
        <p className="text-[12px] leading-5 text-fg-muted">{t("http.body")}</p>
        <div className="flex gap-2">
          <Button size="sm" onClick={onFill}>
            {t("http.fill")}
          </Button>
          <Button size="sm" variant="ghost" onClick={onCancel}>
            {t("http.cancel")}
          </Button>
        </div>
      </div>
    </div>
  );
}

interface RowsProps {
  active: number;
  results: Page["results"];
  onFill: (item: ItemSummary) => void;
  onCopy: (item: ItemSummary, part: "username" | "password" | "totp") => void;
  /** The page's own matches only: their code into the page, and their deletion. */
  onFillCode?: (item: ItemSummary) => void;
  deleting?: string | null;
  onAskDelete?: (item: ItemSummary) => void;
  onDelete?: (item: ItemSummary) => void;
  onCancelDelete?: () => void;
}

function SiteMatches({
  state,
  onOpen,
  onMatching,
  ...rows
}: RowsProps & { state: PopupState; onOpen: () => void; onMatching: (host: boolean) => void }) {
  const t = useText();
  const site = state.site;
  if (!site)
    return <p className="py-6 text-center text-[13px] text-fg-muted">{t("popup.loading")}</p>;
  if (!site.fillable)
    return <p className="py-6 text-center text-[13px] text-fg-muted">{t("popup.noSite")}</p>;
  const header = (
    <div className="flex h-6 items-center gap-2">
      <Icon name="globe" size={16} className="shrink-0 text-fg-muted" />
      <span className="min-w-0 truncate text-[14px] font-semibold" title={site.site}>
        {site.site}
      </span>
      <span className="ml-auto shrink-0 text-[12px] text-fg-subtle">
        {site.items.length === 0
          ? t("popup.noMatch")
          : t("popup.matches", { n: site.items.length })}
      </span>
    </div>
  );
  // The site's logins compared with the page's full host, or with every subdomain of the site.
  const matching = site.host ? (
    <div
      className="flex items-center gap-2.5 rounded-6 bg-inset px-2.5 py-1.5"
      data-testid="popup-matching">
      <div className="min-w-0 flex-1">
        <p className="text-[12px] font-medium">{t("popup.matchHost")}</p>
        <p className="truncate text-[11px] text-fg-subtle">
          {site.hostMatching
            ? t("popup.matchHostOn", { host: site.host })
            : t("popup.matchHostOff", { site: site.site })}
        </p>
      </div>
      <Toggle
        checked={site.hostMatching === true}
        onChange={onMatching}
        ariaLabel={t("popup.matchHost")}
      />
    </div>
  ) : null;
  if (site.neverFill || site.items.length === 0) {
    return (
      <div className="flex flex-1 flex-col gap-3">
        {header}
        {site.neverFill ? null : matching}
        {site.neverFill ? (
          <p className="text-[12px] text-fg-muted">{t("popup.neverFill")}</p>
        ) : (
          <Centered
            icon="lock"
            title={t("noMatch.title")}
            body={t("noMatch.body")}
            action={
              <Button variant="primary" icon="plus" onClick={onOpen}>
                {t("popup.openLockra")}
              </Button>
            }
          />
        )}
      </div>
    );
  }
  const hasCode = site.items.some((item) => item.has_totp);
  return (
    <div className="flex flex-col gap-2">
      {header}
      {matching}
      {site.crossOrigin && state.policy?.cross_origin_frames !== "ask" ? (
        <p className="text-[12px] text-fg-muted">{t("popup.crossOrigin")}</p>
      ) : null}
      <Card padding="none" className="p-1.5">
        {site.items.map((item, index) => (
          <MatchRow
            key={item.item_id}
            item={item}
            mode="fill"
            isActive={index === rows.active}
            {...rows}
          />
        ))}
      </Card>
      {state.pageAccess && hasCode && state.policy?.fill_otp ? (
        <p className="pt-2 text-[12px] text-fg-subtle">{t("popup.otpHint")}</p>
      ) : null}
      <Outcomes items={site.items} results={rows.results} />
    </div>
  );
}

function SearchResults({
  text,
  items,
  error,
  fillable,
  ...rows
}: RowsProps & { text: string; items: ItemSummary[]; error: string | null; fillable: boolean }) {
  const t = useText();
  if (error) return <p className="text-[12px] text-danger">{refusalText(t, error)}</p>;
  if (items.length === 0)
    return (
      <p className="py-6 text-center text-[13px] text-fg-muted">
        {t("popup.searchEmpty", { text })}
      </p>
    );
  return (
    <div className="flex flex-col gap-2">
      <p className="text-[12px] font-medium text-fg-muted">
        {t("popup.results", { n: items.length })}
      </p>
      <Card padding="none" className="p-1.5">
        {items.map((item, index) => (
          <MatchRow
            key={item.item_id}
            item={item}
            mode={item.matches && fillable ? "fill" : "copy"}
            isActive={index === rows.active}
            {...rows}
          />
        ))}
      </Card>
      <p className="pt-1 text-[12px] leading-normal text-fg-subtle">{t("popup.searchHint")}</p>
      <Outcomes items={items} results={rows.results} />
    </div>
  );
}

/** What became of the last fill or copy: Lockra asks first, it copied, or why not. */
function Outcomes({ items, results }: { items: ItemSummary[]; results: Page["results"] }) {
  const t = useText();
  const lines = items.flatMap((item) => {
    const result = results[item.item_id];
    if (!result || (result.outcome === "done" && result.action === "fill")) return [];
    if (result.outcome === "waiting")
      return [{ id: item.item_id, text: t("popup.waiting"), tone: "muted" }];
    if (result.outcome === "done" && result.action === "delete")
      return [{ id: item.item_id, text: t("popup.deleted"), tone: "muted" }];
    if (result.outcome === "done")
      return [{ id: item.item_id, text: t("popup.copied"), tone: "muted" }];
    if (result.outcome === "http_downgrade") return [];
    return [{ id: item.item_id, text: refusalText(t, result.outcome), tone: "danger" }];
  });
  return (
    <>
      {lines.map((line) => (
        <p
          key={line.id}
          role="status"
          className={cx("text-[12px]", line.tone === "danger" ? "text-danger" : "text-fg-muted")}>
          {line.text}
        </p>
      ))}
    </>
  );
}

function MatchRow({
  item,
  mode,
  isActive,
  onFill,
  onCopy,
  onFillCode,
  deleting,
  onAskDelete,
  onDelete,
  onCancelDelete,
}: RowsProps & { item: ItemSummary; mode: "fill" | "copy"; isActive: boolean }) {
  const t = useText();
  const user = item.username || item.email;
  if (deleting === item.item_id && onDelete && onCancelDelete)
    return (
      <DeleteConfirm
        name={user ? `${item.title} · ${user}` : item.title}
        onDelete={() => onDelete(item)}
        onCancel={onCancelDelete}
      />
    );
  const code = mode === "fill" && item.has_totp && onFillCode !== undefined;
  const actions = [
    ...(user
      ? [
          {
            kind: "action" as const,
            id: "username",
            label: t("popup.copyUsername"),
            icon: "user" as const,
          },
        ]
      : []),
    ...(item.has_password
      ? [
          {
            kind: "action" as const,
            id: "password",
            label: t("popup.copyPassword"),
            icon: "field" as const,
          },
        ]
      : []),
    ...(item.has_totp
      ? [{ kind: "action" as const, id: "totp", label: t("popup.copyCode"), icon: "key" as const }]
      : []),
  ];
  return (
    <div
      className={cx(
        "flex h-[60px] items-center gap-3 rounded-6 px-2.5",
        isActive && "bg-nav-active panel",
      )}
      data-testid="match-row">
      <Avatar name={item.title} fallback={user} size={36} />
      <div className="min-w-0 flex-1">
        <p className="truncate text-[14px] font-semibold" title={item.title}>
          {item.title}
        </p>
        <p className="truncate text-[12px] text-fg-muted" title={user}>
          {mode === "copy" ? t("popup.notThisSite", { user }) : user}
        </p>
      </div>
      {mode === "fill" ? (
        <>
          {isActive ? <Keycap>↵</Keycap> : null}
          <Button variant={isActive ? "primary" : "outline"} size="sm" onClick={() => onFill(item)}>
            {t("popup.fill")}
          </Button>
          {code ? (
            <>
              <IconButton
                icon="key"
                label={t("popup.fillCode")}
                onClick={() => onFillCode?.(item)}
              />
              <IconButton
                icon="copy"
                label={t("popup.copyCode")}
                onClick={() => onCopy(item, "totp")}
              />
            </>
          ) : null}
        </>
      ) : (
        <>
          {user ? (
            <IconButton
              icon="user"
              label={t("popup.copyUsername")}
              onClick={() => onCopy(item, "username")}
            />
          ) : null}
          {item.has_password ? (
            <IconButton
              icon="field"
              label={t("popup.copyPassword")}
              onClick={() => onCopy(item, "password")}
            />
          ) : null}
        </>
      )}
      {actions.length > 0 ? (
        <Menu
          label={t("popup.more")}
          trigger={<Icon name="more" size={14} />}
          triggerClassName="inline-flex size-6 items-center justify-center rounded-6 text-fg-muted hover:bg-inset hover:text-fg"
          align="end"
          sections={[
            { items: actions },
            ...(onAskDelete
              ? [
                  {
                    items: [
                      {
                        kind: "action" as const,
                        id: "delete",
                        label: t("popup.delete"),
                        icon: "trash" as const,
                      },
                    ],
                  },
                ]
              : []),
          ]}
          onSelect={(id) => {
            if (id === "delete") onAskDelete?.(item);
            else onCopy(item, id === "username" ? "username" : id === "totp" ? "totp" : "password");
          }}
        />
      ) : null}
    </div>
  );
}

/** Delete this login? It goes from Lockra and the synced devices, only on 「删除」; the focus
 *  starts on 「取消」. */
function DeleteConfirm({
  name,
  onDelete,
  onCancel,
}: {
  name: string;
  onDelete: () => void;
  onCancel: () => void;
}) {
  const t = useText();
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => box.current?.querySelectorAll("button")[1]?.focus(), []);
  return (
    <div
      ref={box}
      className="flex flex-col gap-2 rounded-6 bg-inset px-2.5 py-2"
      data-testid="delete-confirm">
      <p className="truncate text-[13px] font-semibold" title={name}>
        {t("popup.deleteTitle", { name })}
      </p>
      <p className="text-[12px] leading-snug text-fg-muted">{t("popup.deleteNote")}</p>
      <div className="flex gap-2">
        <Button variant="danger" size="sm" icon="trash" onClick={onDelete}>
          {t("popup.deleteConfirm")}
        </Button>
        <Button variant="ghost" size="sm" onClick={onCancel}>
          {t("popup.cancel")}
        </Button>
      </div>
    </div>
  );
}
