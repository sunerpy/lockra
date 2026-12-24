// 关联建议, on the desktop only: the logins without a code and the code accounts that look like their
// own, as the core finds them by the code's issuer and account (`link_suggestions`). A search and the
// levels narrow the list; the user links the ticked ones shown at once, or links or ignores one at a
// time; an ignored pair stays ignored on this device until it is brought back. The phone links one
// login at a time, in its edit page.
import {
  ALL_LINK_LEVELS,
  type AccountColor,
  type LinkConfidence,
  type LinkLevelFilter,
  type LinkPair,
  type LinkRow,
  type LinkSuggestion,
  type LinkSuggestions,
  entryLabel,
  filterLinkRows,
  isLinkLevelFilter,
  itemAccount,
  itemName,
  linkLevelCounts,
} from "@lockra/shared";
import {
  Badge,
  type BadgeTone,
  Button,
  Dialog,
  EmptyState,
  EntryAvatar,
  FilterChips,
  Icon,
  Input,
  useBackend,
  useItems,
  useT,
  useUiState,
} from "@lockra/ui";
import { useCallback, useEffect, useMemo, useState } from "react";
import { useDispatch } from "../../app/dispatch";
import { useToaster } from "../../app/notices";

/** The suggestions, asked for while password management is on and the vault open, and again
 *  whenever the logins change (`items_rev`) or an account's name does; `undefined` until the
 *  first answer. `refresh` asks again: an ignored pair changes neither. */
export function useLinkSuggestions(): {
  view: LinkSuggestions | undefined;
  refresh: () => void;
} {
  const { backend } = useBackend();
  const { features, phase, items_rev: rev, entries } = useUiState();
  const on = features.passwords && phase === "unlocked";
  const names = useMemo(
    () => JSON.stringify(entries.map((e) => [e.id, e.issuer, e.account])),
    [entries],
  );
  const [asked, setAsked] = useState(0);
  // A new answer for each revision of the logins, each change of the accounts' names and each
  // refresh; none while locked or without password management.
  const want = on ? `${rev}\n${asked}\n${names}` : null;
  const [view, setView] = useState<LinkSuggestions | undefined>(undefined);
  useEffect(() => {
    if (want === null) return;
    let alive = true;
    backend.dispatch({ command: "link_suggestions" }).then(
      (answer) => {
        if (alive) setView(answer);
      },
      // The suggestions are no answer to anything the user did: a failure keeps the last ones,
      // and the next change asks again.
      () => undefined,
    );
    return () => {
      alive = false;
    };
  }, [backend, want]);
  const refresh = useCallback(() => setAsked((n) => n + 1), []);
  // The last answer stays while the next one is on its way.
  return { view: want === null ? undefined : view, refresh };
}

const LEVEL_TONES: Record<LinkConfidence, BadgeTone> = {
  high: "ok",
  medium: "info",
  low: "neutral",
};

function pairKey(pair: LinkPair): string {
  return `${pair.item_id} ${pair.entry_id}`;
}

/** `choices` without those of `login`'s rows. */
function withoutLogin(choices: ReadonlyMap<string, boolean>, login: string): Map<string, boolean> {
  return new Map([...choices].filter(([key]) => !key.startsWith(`${login} `)));
}

function pairOf(suggestion: LinkSuggestion): LinkPair {
  return { item_id: suggestion.item_id, entry_id: suggestion.entry_id };
}

/** The suggestions in their order, a row each: the login, its account, how sure the core is, and
 *  its own 关联 and 忽略; the ticked ones go together with 关联所选. */
export function LinkSuggestionsDialog({
  view,
  onChanged,
  onClose,
}: {
  view: LinkSuggestions | undefined;
  /** The suggestions changed: ask for them again. */
  onChanged: () => void;
  onClose: () => void;
}) {
  const t = useT();
  const { entries } = useUiState();
  const items = useItems();
  const dispatch = useDispatch();
  const toaster = useToaster();
  // What the user ticked or unticked; every other row is as the core suggests it.
  const [chosen, setChosen] = useState<ReadonlyMap<string, boolean>>(new Map());
  // A command on its way: 关联所选 shows its spinner, every other button waits.
  const [working, setWorking] = useState<"apply" | "row" | null>(null);
  const busy = working !== null;
  // The search and the level shown; the ticks of the rows they hide stay.
  const [query, setQuery] = useState("");
  const [level, setLevel] = useState<LinkLevelFilter>(ALL_LINK_LEVELS);
  const rows = useMemo<LinkRow[]>(
    () =>
      (view?.suggestions ?? []).flatMap((suggestion) => {
        // A login or an account gone since the answer, or a login linked since: its row waits
        // for the next one.
        const item = items?.find((i) => i.id === suggestion.item_id);
        const entry = entries.find((e) => e.id === suggestion.entry_id);
        const linked = entries.some((e) => e.id === item?.totp_entry);
        return item && entry && !linked ? [{ suggestion, item, entry }] : [];
      }),
    [view, items, entries],
  );
  const levels = useMemo(() => linkLevelCounts(rows), [rows]);
  // A level that has no row left (all linked or ignored) shows them all again.
  const shownLevel = levels.some((l) => l.level === level) ? level : ALL_LINK_LEVELS;
  const visible = useMemo(() => filterLinkRows(rows, query, shownLevel), [rows, query, shownLevel]);
  const filtered = query.trim() !== "" || shownLevel !== ALL_LINK_LEVELS;
  const isTicked = (s: LinkSuggestion) => chosen.get(pairKey(s)) ?? s.selected_by_default;
  // The ticked rows shown, one code a login, whatever the choices left from earlier answers say:
  // what 关联所选 links (as on the codes page, only what the search shows).
  const ticked = visible.filter(
    (r, i) =>
      isTicked(r.suggestion) &&
      !visible
        .slice(0, i)
        .some((o) => o.suggestion.item_id === r.suggestion.item_id && isTicked(o.suggestion)),
  );
  const ignored = view?.ignored ?? 0;

  const tick = (s: LinkSuggestion, on: boolean) =>
    setChosen((current) => {
      // One code a login: ticking one of its rows unticks the others, those shown and those an
      // ignored pair may bring back.
      const next = on ? withoutLogin(current, s.item_id) : new Map(current);
      if (on)
        for (const r of rows)
          if (r.suggestion.item_id === s.item_id) next.set(pairKey(r.suggestion), false);
      next.set(pairKey(s), on);
      return next;
    });
  // A login linked or one of its rows ignored: its other rows are as the next answer suggests.
  const forget = (logins: readonly string[]) =>
    setChosen((current) => logins.reduce<ReadonlyMap<string, boolean>>(withoutLogin, current));
  // 全选 and 全不选 take the rows shown; 全选 leaves the choice between a login's codes to the user.
  const selectAll = () =>
    setChosen((current) => {
      const next = new Map(current);
      for (const r of visible) if (!r.suggestion.ambiguous) next.set(pairKey(r.suggestion), true);
      return next;
    });
  const selectNone = () =>
    setChosen((current) => {
      const next = new Map(current);
      for (const r of visible) next.set(pairKey(r.suggestion), false);
      return next;
    });
  const clearFilters = () => {
    setQuery("");
    setLevel(ALL_LINK_LEVELS);
  };
  const levelChips = [
    { value: ALL_LINK_LEVELS, label: t("passwords.links.all"), count: rows.length },
    ...levels.map((l) => ({
      value: l.level,
      label: t(`passwords.links.level.${l.level}`),
      count: l.count,
    })),
  ];

  const run = async (kind: "apply" | "row", work: () => Promise<unknown>) => {
    setWorking(kind);
    try {
      await work();
    } finally {
      setWorking(null);
      onChanged();
    }
  };
  const link = (kind: "apply" | "row", links: LinkPair[]) =>
    run(kind, async () => {
      const outcome = await dispatch({ command: "link_suggestions_apply", links });
      if (outcome === undefined) return;
      forget(links.map((l) => l.item_id));
      const said = [
        ...(outcome.linked > 0 ? [t("passwords.links.linked", { n: outcome.linked })] : []),
        ...(outcome.skipped > 0 ? [t("passwords.links.skipped", { n: outcome.skipped })] : []),
      ];
      if (said.length > 0) toaster.info(said.join(" · "));
    });
  const ignore = (pair: LinkPair) =>
    run("row", async () => {
      await dispatch({ command: "link_suggestions_ignore", links: [pair] });
      forget([pair.item_id]);
    });
  const restore = () => run("row", () => dispatch({ command: "link_suggestions_restore" }));

  const restoreButton = ignored > 0 && (
    <Button
      variant="text"
      size="sm"
      onClick={() => void restore()}
      disabled={busy}
      data-testid="link-suggestions-restore">
      {t("passwords.links.restore", { n: ignored })}
    </Button>
  );
  const empty = view !== undefined && rows.length === 0;

  return (
    <Dialog
      open
      scroll
      width={640}
      title={t("passwords.links.title")}
      onClose={onClose}
      actions={
        <>
          {!empty && restoreButton}
          <Button variant="ghost" onClick={onClose}>
            {t("common.close")}
          </Button>
          {!empty && (
            <Button
              variant="primary"
              icon="link"
              onClick={() =>
                void link(
                  "apply",
                  ticked.map((r) => pairOf(r.suggestion)),
                )
              }
              disabled={ticked.length === 0 || busy}
              loading={working === "apply"}
              data-testid="link-suggestions-apply">
              {ticked.length === 0
                ? t("passwords.links.applyNone")
                : t("passwords.links.apply", { n: ticked.length })}
            </Button>
          )}
        </>
      }>
      <div className="flex flex-col gap-3" data-testid="link-suggestions">
        <p>{t("passwords.links.intro")}</p>
        {empty ? (
          <EmptyState
            compact
            icon="link"
            title={t("passwords.links.empty")}
            actions={restoreButton || undefined}>
            {t("passwords.links.emptyBody")}
          </EmptyState>
        ) : (
          <>
            <Input
              type="search"
              icon="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={t("passwords.links.search")}
              aria-label={t("passwords.links.search")}
              data-testid="link-suggestions-search"
            />
            {levels.length > 1 && (
              <FilterChips
                label={t("passwords.links.levelLabel")}
                options={levelChips}
                value={shownLevel}
                onChange={(value) => {
                  if (isLinkLevelFilter(value)) setLevel(value);
                }}
                data-testid="link-suggestions-levels"
              />
            )}
            <div className="flex items-center gap-3">
              <span
                className="mono flex-1 text-[12px] text-fg-subtle"
                data-testid="link-suggestions-count">
                {t("passwords.links.selected", { n: ticked.length })}
              </span>
              <Button
                variant="text"
                size="sm"
                onClick={selectAll}
                disabled={busy || visible.length === 0}>
                {t("codes.selectAll")}
              </Button>
              <Button
                variant="text-muted"
                size="sm"
                onClick={selectNone}
                disabled={busy || visible.length === 0}>
                {t("codes.selectNone")}
              </Button>
            </div>
            {visible.length === 0 && filtered && (
              <EmptyState
                compact
                icon="search"
                title={t("passwords.links.noMatch")}
                actions={
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={clearFilters}
                    data-testid="link-suggestions-clear">
                    {t("passwords.links.clearFilters")}
                  </Button>
                }
              />
            )}
            <ul className="flex flex-col">
              {visible.map(({ suggestion, item, entry }) => {
                const login = itemName(item);
                const code = entryLabel(entry.issuer, entry.account);
                return (
                  <li
                    key={pairKey(suggestion)}
                    className="flex items-center gap-3 rounded-6 px-2 py-2 hover:bg-inset"
                    data-testid="link-suggestion">
                    <label className="flex min-w-0 flex-1 cursor-pointer items-center gap-3">
                      <input
                        type="checkbox"
                        className="size-4 shrink-0 accent-accent"
                        checked={isTicked(suggestion)}
                        onChange={(e) => tick(suggestion, e.target.checked)}
                        disabled={busy}
                        aria-label={t("passwords.links.rowLabel", { login, code })}
                      />
                      <span className="flex min-w-0 flex-1 flex-col gap-1.5">
                        <span className="grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-2">
                          <Party
                            name={login}
                            account={itemAccount(item)}
                            color={item.color}
                            mark={item.mark}
                          />
                          <Icon name="arrowRight" size={14} className="text-fg-subtle" />
                          <Party
                            name={code}
                            avatar={[entry.issuer, entry.account]}
                            color={entry.color}
                            mark={entry.mark}
                          />
                        </span>
                        <span className="flex flex-wrap items-center gap-1.5">
                          <Badge tone={LEVEL_TONES[suggestion.confidence]}>
                            {t(`passwords.links.level.${suggestion.confidence}`)}
                          </Badge>
                          {suggestion.ambiguous && (
                            <Badge tone="warn" title={t("passwords.links.ambiguousHint")}>
                              {t("passwords.links.ambiguous")}
                            </Badge>
                          )}
                        </span>
                      </span>
                    </label>
                    <Button
                      variant="text"
                      size="sm"
                      onClick={() => void link("row", [pairOf(suggestion)])}
                      disabled={busy}
                      data-testid="link-suggestion-link">
                      {t("passwords.links.link")}
                    </Button>
                    <Button
                      variant="text-muted"
                      size="sm"
                      onClick={() => void ignore(pairOf(suggestion))}
                      disabled={busy}
                      data-testid="link-suggestion-ignore">
                      {t("passwords.links.ignore")}
                    </Button>
                  </li>
                );
              })}
            </ul>
          </>
        )}
      </div>
    </Dialog>
  );
}

/** One side of a suggestion: the avatar, the name and, for a login, who it signs in as. */
function Party({
  name,
  account = "",
  avatar = [name, account],
  color,
  mark,
}: {
  name: string;
  account?: string;
  /** What the avatar takes its letter and colour from (an account's issuer and account). */
  avatar?: [string, string];
  color: AccountColor;
  mark: string | null;
}) {
  return (
    <span className="flex min-w-0 items-center gap-2">
      <EntryAvatar issuer={avatar[0]} account={avatar[1]} color={color} mark={mark} size={24} />
      <span className="flex min-w-0 flex-col">
        <span className="truncate text-[13px] text-fg" title={name}>
          {name}
        </span>
        {account !== "" && (
          <span className="truncate text-[11px] text-fg-muted" title={account}>
            {account}
          </span>
        )}
      </span>
    </span>
  );
}
