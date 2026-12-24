// The passwords page (boards 01–05 of Penpot 「Lockra 密码管理」): its header with the search and the
// add menu, the filters (全部, 收藏, each group, 未分组) and the tags beside them, the sort, the row
// height and the list's ⋯ menu (and 关联建议 while the core has some, or some are ignored), then the
// list of logins and, beside it at 3 : 2, the details of the one selected (the overview while none
// is). The header and the tools stay; the list and the details scroll on their own. A click or ↑ ↓
// selects a login and the detail pane shows it; Enter copies its password; a right click (or the
// context-menu key) opens its menu. The logins come from `items_list` (`useItems`), asked for again
// whenever the state's `items_rev` moves; nothing of them is in the state itself.
import {
  ALL_GROUPS,
  type CopyPart,
  ITEM_ROWS,
  ITEM_SORTS,
  type ItemRows,
  type ItemSort,
  type ItemView,
  NO_GROUP,
  errorText,
  filterItems,
  itemAccount,
  itemGroups,
  itemName,
  itemSections,
  itemTags,
  sortItems,
} from "@lockra/shared";
import {
  Banner,
  Button,
  Card,
  ContextMenu,
  EmptyState,
  FilterChips,
  Icon,
  Input,
  Menu,
  type MenuPoint,
  type MenuSection,
  PageHeader,
  PasswordRow,
  Segmented,
  Select,
  SkeletonRows,
  TagFilter,
  cx,
  useFlash,
  useItemFilterChips,
  useItems,
  useItemsFailure,
  useT,
  useUiState,
} from "@lockra/ui";
import {
  type KeyboardEvent,
  type MouseEvent,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
} from "react";
import { useDispatch } from "../app/dispatch";
import { useShell } from "../app/shell-state";
import { ItemDetail, THIN_SCROLLBAR } from "../features/items/ItemDetail";
import { ItemsOverview } from "../features/items/ItemsOverview";
import { LinkSuggestionsDialog, useLinkSuggestions } from "../features/items/LinkSuggestions";
import { useItemActions } from "../features/items/actions";

/** A login's menu: what it offers, shared by the "⋯" button and the right click. */
function useRowMenu() {
  const t = useT();
  const shell = useShell();
  const dispatch = useDispatch();
  const actions = useItemActions();
  const sections = (item: ItemView): MenuSection[] => [
    {
      items: [
        ...(itemAccount(item) !== ""
          ? [
              {
                kind: "action" as const,
                id: "copy-username",
                label: t("passwords.menu.copyUsername"),
                icon: "user" as const,
              },
            ]
          : []),
        ...(item.has_password
          ? [
              {
                kind: "action" as const,
                id: "copy-password",
                label: t("passwords.menu.copyPassword"),
                icon: "field" as const,
              },
            ]
          : []),
        ...(item.totp_entry !== null
          ? [
              {
                kind: "action" as const,
                id: "copy-code",
                label: t("passwords.menu.copyCode"),
                icon: "key" as const,
              },
            ]
          : []),
        ...(item.has_password
          ? [
              {
                kind: "action" as const,
                id: "reveal",
                label: t("passwords.menu.reveal"),
                icon: "eye" as const,
              },
            ]
          : []),
      ],
    },
    {
      items: [
        ...(item.read_only
          ? []
          : [
              {
                kind: "action" as const,
                id: "edit",
                label: t("passwords.menu.edit"),
                icon: "edit" as const,
              },
            ]),
        ...(item.read_only
          ? []
          : [
              {
                kind: "action" as const,
                id: "favorite",
                label: item.favorite
                  ? t("passwords.menu.unfavorite")
                  : t("passwords.menu.favorite"),
                icon: "star" as const,
              },
              {
                kind: "action" as const,
                id: "move",
                label: t("passwords.menu.move"),
                icon: "folder" as const,
              },
            ]),
      ],
    },
    { items: [{ kind: "action", id: "delete", label: t("passwords.menu.delete"), icon: "trash" }] },
  ];
  const run = (item: ItemView, id: string, copied: (part: CopyPart) => void) => {
    const copy = (part: CopyPart) =>
      void actions.copy(item, part).then((done) => {
        if (done) copied(part);
      });
    if (id === "copy-username")
      copy({ type: itemAccount(item) === item.username ? "username" : "email" });
    else if (id === "copy-password") copy({ type: "password" });
    else if (id === "copy-code") copy({ type: "totp" });
    else if (id === "reveal") shell.open({ type: "item_reveal", id: item.id });
    else if (id === "edit") shell.open({ type: "item_edit", id: item.id });
    else if (id === "favorite")
      void dispatch({ command: "item_update", id: item.id, patch: { favorite: !item.favorite } });
    else if (id === "move") shell.open({ type: "item_move", id: item.id });
    else shell.open({ type: "item_delete", id: item.id });
  };
  return { sections, run };
}

export function Passwords() {
  const t = useT();
  const state = useUiState();
  const shell = useShell();
  const dispatch = useDispatch();
  const searchId = useId();
  const list = useRef<HTMLDivElement>(null);
  const loaded = useItems();
  const failure = useItemsFailure();
  const actions = useItemActions();
  const menu = useRowMenu();
  const [query, setQuery] = useState("");
  const [group, setGroup] = useState(ALL_GROUPS);
  const [tags, setTags] = useState<string[]>([]);
  const [context, setContext] = useState<{ item: ItemView; at: MenuPoint } | null>(null);
  const links = useLinkSuggestions();
  const [linking, setLinking] = useState(false);
  const suggested = links.view?.suggestions.length ?? 0;
  // The row just copied says so for a moment: "<id>:<part>".
  const [copiedKey, flash] = useFlash();
  const items = useMemo(() => loaded ?? [], [loaded]);
  const { settings } = state;
  const filters = useItemFilterChips(items);
  // A filter or a tag that no longer exists (its last login moved) shows everything again.
  const activeGroup = filters.some((f) => f.value === group) ? group : ALL_GROUPS;
  const tagCounts = useMemo(() => itemTags(items), [items]);
  const activeTags = useMemo(
    () => tags.filter((tag) => tagCounts.some((c) => c.tag === tag)),
    [tags, tagCounts],
  );
  const sorted = useMemo(() => sortItems(items, settings.item_sort), [items, settings.item_sort]);
  const visible = useMemo(
    () => filterItems(sorted, query, activeGroup, activeTags),
    [sorted, query, activeGroup, activeTags],
  );
  const groups = useMemo(() => itemGroups(items), [items]);
  // Sections in 全部 only, as on the codes page: any other filter is one flat list.
  const grouped = activeGroup === ALL_GROUPS && groups.length > 0;
  const sections = useMemo(
    () => (grouped ? itemSections(visible) : [{ key: NO_GROUP, items: visible }]),
    [grouped, visible],
  );
  const folded = useMemo(() => new Set(state.item_collapsed_groups), [state.item_collapsed_groups]);
  const searching = query.trim() !== "";
  const { selectedItem: selectedId, selectItem: setSelectedId } = shell;
  const selected = items.find((i) => i.id === selectedId);

  useEffect(() => {
    if (shell.searchFocus > 0) document.getElementById(searchId)?.focus();
  }, [shell.searchFocus, searchId]);

  const copiedLabel = (part: CopyPart["type"]) =>
    t("notice.itemCopiedKept", { part: t(`notice.copiedPart.${part}`) });
  const COPIED: readonly CopyPart["type"][] = ["username", "email", "password", "totp", "field"];
  const copy = (item: ItemView, part: CopyPart) =>
    void actions.copy(item, part).then((done) => {
      if (done) flash(`${item.id}:${part.type}`);
    });
  const rowCopied = (item: ItemView) => {
    if (copiedKey === undefined || !copiedKey.startsWith(`${item.id}:`)) return undefined;
    const part = COPIED.find((p) => p === copiedKey.slice(item.id.length + 1));
    return part === undefined ? undefined : copiedLabel(part);
  };

  const fold = (keys: readonly string[]) =>
    void dispatch({ command: "view_collapse_items", groups: [...keys] });
  const toggleFold = (key: string) =>
    fold(folded.has(key) ? [...folded].filter((k) => k !== key) : [...folded, key]);
  const allKeys = useMemo(() => itemSections(items).map((s) => s.key), [items]);

  // A login picked in the overview: the overview goes with the button, so the focus moves to the
  // login's row (in view in the list), or to the details when the row is filtered or folded away.
  const focusAfterPick = useRef<string | null>(null);
  const pickFromOverview = (id: string) => {
    focusAfterPick.current = id;
    setSelectedId(id);
  };
  useEffect(() => {
    const id = focusAfterPick.current;
    if (id === null || id !== selectedId) return;
    focusAfterPick.current = null;
    const row = Array.from(
      list.current?.querySelectorAll<HTMLElement>('[data-testid="password-row"]') ?? [],
    ).find((r) => r.dataset.item === id);
    (row ?? document.querySelector<HTMLElement>('[data-testid="item-detail"]'))?.focus();
  }, [selectedId]);

  const rows = () =>
    Array.from(list.current?.querySelectorAll<HTMLElement>('[data-testid="password-row"]') ?? []);
  const openContext = (row: HTMLElement, item: ItemView, pointer?: MenuPoint) => {
    row.focus();
    const box = row.getBoundingClientRect();
    setContext({ item, at: pointer ?? { x: box.right - 48, y: box.top + box.height / 2 } });
  };
  const onRowContextMenu = (event: MouseEvent<HTMLDivElement>, item: ItemView) => {
    event.preventDefault();
    const keyboard = event.clientX === 0 && event.clientY === 0;
    openContext(
      event.currentTarget,
      item,
      keyboard ? undefined : { x: event.clientX, y: event.clientY },
    );
  };
  const onListKey = (event: KeyboardEvent<HTMLDivElement>) => {
    const all = rows();
    const at = all.findIndex((row) => row === event.target);
    if (at < 0) return;
    const row = all[at];
    if (row && (event.key === "ContextMenu" || (event.shiftKey && event.key === "F10"))) {
      event.preventDefault();
      const item = items.find((i) => i.id === row.dataset.item);
      if (item) openContext(row, item);
      return;
    }
    const next =
      event.key === "ArrowDown"
        ? at + 1
        : event.key === "ArrowUp"
          ? at - 1
          : event.key === "Home"
            ? 0
            : event.key === "End"
              ? all.length - 1
              : undefined;
    if (next === undefined) return;
    event.preventDefault();
    if (next < 0) {
      document.getElementById(searchId)?.focus();
      return;
    }
    const target = all[Math.min(next, all.length - 1)];
    target?.focus();
    if (target?.dataset.item) setSelectedId(target.dataset.item);
  };
  const onSearchKey = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === "ArrowDown") {
      event.preventDefault();
      const first = rows()[0];
      first?.focus();
      if (first?.dataset.item) setSelectedId(first.dataset.item);
    } else if (event.key === "Enter") {
      event.preventDefault();
      const first = visible[0];
      if (first) setSelectedId(first.id);
    } else if (event.key === "Escape" && query !== "") {
      event.preventDefault();
      setQuery("");
    }
  };
  const setSort = (item_sort: ItemSort) =>
    void dispatch({ command: "settings_set", settings: { ...settings, item_sort } });
  const setRows = (item_rows: ItemRows) =>
    void dispatch({ command: "settings_set", settings: { ...settings, item_rows } });
  const compact = settings.item_rows === "compact";
  const toolSections: MenuSection[] = grouped
    ? [
        {
          items: [
            ...(allKeys.some((k) => !folded.has(k))
              ? [
                  {
                    kind: "action" as const,
                    id: "collapse-all",
                    label: t("passwords.collapseAll"),
                    icon: "chevronUp" as const,
                  },
                ]
              : []),
            ...(allKeys.some((k) => folded.has(k))
              ? [
                  {
                    kind: "action" as const,
                    id: "expand-all",
                    label: t("passwords.expandAll"),
                    icon: "chevronDown" as const,
                  },
                ]
              : []),
          ],
        },
      ]
    : [];
  const sectionName = (key: string) => (key === NO_GROUP ? t("codes.groupNone") : key);
  const loading = loaded === undefined;

  return (
    <div className="flex h-full min-h-0 flex-col gap-4" data-testid="page-passwords">
      <PageHeader
        className="shrink-0"
        title={t("passwords.title")}
        subtitle={<PasswordsFacts count={items.length} groups={groups.length} />}
        actions={
          <>
            {items.length > 0 && (
              <Input
                id={searchId}
                size="xl"
                pill
                icon="search"
                keys="/"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                onKeyDown={onSearchKey}
                placeholder={t("passwords.search")}
                aria-label={t("passwords.search")}
                // Narrower than the codes' (36vw): 「生成器」 sits beside it, and a 960 px window
                // keeps room for the title.
                className="w-[min(26rem,30vw)]"
                data-testid="passwords-search"
              />
            )}
            <GeneratorButton />
            <AddItemMenu />
          </>
        }
      />
      {failure.error !== null && (
        <Banner
          tone="danger"
          marker="bar"
          className="shrink-0"
          title={t("passwords.loadFailed")}
          actions={
            <Button size="sm" variant="outline" onClick={failure.retry}>
              {t("passwords.retry")}
            </Button>
          }>
          {errorText(t, failure.error)}
        </Banner>
      )}
      {!loading && items.length === 0 ? (
        <Card className="shrink-0">
          <EmptyState
            icon="lock"
            title={t("passwords.emptyTitle")}
            actions={
              <>
                <Button variant="primary" icon="download" onClick={() => shell.navigate("import")}>
                  {t("passwords.emptyImport")}
                </Button>
                <Button icon="plus" onClick={() => shell.open({ type: "item_new" })}>
                  {t("passwords.emptyAdd")}
                </Button>
              </>
            }>
            {t("passwords.emptyBody")}
          </EmptyState>
        </Card>
      ) : (
        <>
          <div className="flex shrink-0 flex-wrap items-center gap-2" data-testid="passwords-tools">
            {filters.length > 1 && (
              <FilterChips
                label={t("codes.chips.label")}
                options={filters}
                value={activeGroup}
                onChange={setGroup}
                data-testid="passwords-chips"
              />
            )}
            {tagCounts.length > 0 && (
              <TagFilter
                tags={tagCounts}
                value={activeTags}
                onChange={setTags}
                data-testid="passwords-tags"
              />
            )}
            <span className="flex-1" />
            {(suggested > 0 || (links.view?.ignored ?? 0) > 0) && (
              <Button
                variant="text"
                size="sm"
                icon="link"
                onClick={() => setLinking(true)}
                data-testid="passwords-link-suggestions">
                {suggested > 0
                  ? t("passwords.links.open", { n: suggested })
                  : t("passwords.links.openNone")}
              </Button>
            )}
            <Select
              aria-label={t("passwords.sort.label")}
              value={settings.item_sort}
              onChange={setSort}
              options={ITEM_SORTS.map((value) => ({ value, label: t(`passwords.sort.${value}`) }))}
              data-testid="passwords-sort"
            />
            <Segmented
              label={t("passwords.rows.label")}
              iconOnly
              value={settings.item_rows}
              onChange={setRows}
              options={ITEM_ROWS.map((value) => ({
                value,
                label: t(`passwords.rows.${value}`),
                icon: value === "compact" ? ("listCompact" as const) : ("list" as const),
              }))}
              data-testid="passwords-rows"
            />
            {toolSections.some((s) => s.items.length > 0) && (
              <Menu
                label={t("passwords.more")}
                title={t("passwords.more")}
                align="end"
                sections={toolSections}
                onSelect={(id) => fold(id === "collapse-all" ? allKeys : [])}
                data-testid="passwords-more"
                triggerClassName="inline-flex size-[28px] items-center justify-center rounded-6 bg-surface text-fg-muted hairline transition-colors hover:bg-inset hover:text-fg"
                trigger={<Icon name="more" size={16} />}
              />
            )}
          </div>
          {/* One row as tall as what the header and the tools leave; each pane scrolls on its own. */}
          <div
            className="grid min-h-[320px] flex-1 grid-cols-[minmax(0,3fr)_minmax(0,2fr)] grid-rows-[minmax(0,1fr)] gap-4"
            data-testid="passwords-split">
            <Card padding="none" className="@container flex min-h-0 min-w-0 flex-col">
              {/* The padding sits inside the scroller: a sticky heading meets its top edge, with no
                  band above it where the rows would show. A row that ↑ brings into view stops
                  under the heading (`scroll-pt-8`), not behind it. */}
              <div
                className={cx("min-h-0 flex-1 scroll-pt-8 overflow-y-auto", THIN_SCROLLBAR)}
                data-testid="passwords-scroll">
                <div className="p-1.5">
                  {loading ? (
                    <SkeletonRows label={t("passwords.loading")} />
                  ) : visible.length === 0 ? (
                    <EmptyState
                      compact
                      icon="search"
                      title={t("passwords.noMatch", { query: query.trim() })}
                      actions={
                        searching ? (
                          <Button
                            icon="plus"
                            onClick={() => shell.open({ type: "item_new", title: query.trim() })}
                            data-testid="passwords-create-from-search">
                            {t("passwords.noMatchCreate", { query: query.trim() })}
                          </Button>
                        ) : undefined
                      }>
                      {t("passwords.noMatchBody")}
                    </EmptyState>
                  ) : (
                    <div ref={list} onKeyDown={onListKey} data-testid="passwords-list">
                      {sections.map((section) => {
                        const name = sectionName(section.key);
                        const open = !grouped || searching || !folded.has(section.key);
                        return (
                          <section
                            key={section.key === NO_GROUP ? "\u0000" : section.key}
                            aria-label={grouped ? name : undefined}
                            data-testid={grouped ? "passwords-section" : undefined}>
                            {grouped && (
                              <button
                                type="button"
                                aria-expanded={open}
                                disabled={searching}
                                onClick={() => toggleFold(section.key)}
                                data-testid="passwords-group-toggle"
                                // It stays at the top of the list while its rows scroll under it, on the
                                // card's opaque surface (澄空's fill is translucent).
                                className="sticky top-0 z-[1] flex h-7 w-full min-w-0 items-center gap-1.5 rounded-6 bg-surface-solid px-2 text-left text-[12px] font-medium text-fg-muted outline-none transition-colors hover:bg-inset focus-visible:bg-inset disabled:hover:bg-surface-solid">
                                <Icon name={open ? "chevronDown" : "chevronRight"} size={14} />
                                <span
                                  className="min-w-0 truncate"
                                  {...(section.key === NO_GROUP ? {} : { "data-user-text": "" })}>
                                  {name}
                                </span>
                                <span className="ml-auto mono text-[11px] text-fg-subtle">
                                  {section.items.length}
                                </span>
                              </button>
                            )}
                            {open && (
                              <div role="listbox" aria-label={grouped ? name : t("passwords.list")}>
                                {section.items.map((item) => (
                                  <PasswordRow
                                    key={item.id}
                                    item={item}
                                    compact={compact}
                                    selected={item.id === selectedId}
                                    onSelect={() => setSelectedId(item.id)}
                                    onCopyPassword={() => copy(item, { type: "password" })}
                                    onCopyUsername={() =>
                                      copy(item, {
                                        type:
                                          itemAccount(item) === item.username
                                            ? "username"
                                            : "email",
                                      })
                                    }
                                    onContextMenu={(event) => onRowContextMenu(event, item)}
                                    copied={rowCopied(item)}
                                    menu={
                                      <Menu
                                        label={t("passwords.actions")}
                                        triggerLabel={`${t("passwords.actions")} · ${itemName(item)}`}
                                        title={t("passwords.actions")}
                                        align="end"
                                        sections={menu.sections(item)}
                                        onSelect={(id) =>
                                          menu.run(item, id, (part) =>
                                            flash(`${item.id}:${part.type}`),
                                          )
                                        }
                                        data-testid="password-row-menu"
                                        triggerClassName="inline-flex h-7 w-7 items-center justify-center rounded-6 text-fg-muted transition-colors hover:bg-inset2 hover:text-fg"
                                        trigger={<Icon name="more" size={16} />}
                                      />
                                    }
                                  />
                                ))}
                              </div>
                            )}
                          </section>
                        );
                      })}
                    </div>
                  )}
                </div>
              </div>
            </Card>
            <div className="min-h-0 min-w-0" data-testid="passwords-detail">
              {selected === undefined ? (
                <ItemsOverview
                  items={items}
                  suggestions={suggested}
                  onShowLinks={() => setLinking(true)}
                  onSelect={pickFromOverview}
                />
              ) : (
                <ItemDetail item={selected} />
              )}
            </div>
          </div>
          <ContextMenu
            at={context?.at ?? null}
            label={t("passwords.actions")}
            sections={context === null ? [] : menu.sections(context.item)}
            onSelect={(id) => {
              if (context !== null)
                menu.run(context.item, id, (part) => flash(`${context.item.id}:${part.type}`));
            }}
            onClose={() => setContext(null)}
            data-testid="password-context"
          />
          {linking && (
            <LinkSuggestionsDialog
              view={links.view}
              onChanged={links.refresh}
              onClose={() => setLinking(false)}
            />
          )}
        </>
      )}
    </div>
  );
}

/** The header's facts: the logins, the groups and, in a sync space, how it stands. */
function PasswordsFacts({ count, groups }: { count: number; groups: number }) {
  const t = useT();
  const { sync } = useUiState();
  const facts = [count === 0 ? t("passwords.none") : t("passwords.count", { n: count })];
  if (groups > 0) facts.push(t("codes.groupsCount", { n: groups }));
  const state = sync.space?.status.state;
  if (state === "synced") facts.push(t("codes.allSynced"));
  else if (state === "syncing") facts.push(t("codes.hero.syncing"));
  else if (state === "failed") facts.push(t("codes.hero.syncFailed"));
  return facts.join(" · ");
}

/** 「生成器」 beside the add menu: the generator page, a part of 密码 (Ctrl G and 「生成密码…」 go
 *  there too). */
function GeneratorButton() {
  const t = useT();
  const shell = useShell();
  const label = t("shell.nav.generator");
  return (
    <button
      type="button"
      title={`${label} · Ctrl G`}
      onClick={() => shell.navigate("generator")}
      data-testid="passwords-generator"
      className="inline-flex h-13.5 items-center gap-2 rounded-pill bg-surface px-5 text-[14px] font-medium whitespace-nowrap text-fg hairline panel transition-colors hover:bg-inset">
      <Icon name="dice" size={18} className="text-fg-muted" />
      {label}
    </button>
  );
}

/** The page's main action (board 04-f): a new login, the generator page, an import. */
export function AddItemMenu() {
  const t = useT();
  const shell = useShell();
  const sections: MenuSection[] = [
    {
      items: [
        { kind: "action", id: "new", label: `${t("passwords.add.new")} · Ctrl N`, icon: "plus" },
        {
          kind: "action",
          id: "generate",
          label: `${t("passwords.add.generate")} · Ctrl G`,
          icon: "dice",
        },
      ],
    },
    {
      items: [{ kind: "action", id: "import", label: t("passwords.add.import"), icon: "download" }],
    },
  ];
  const onSelect = (id: string) => {
    if (id === "new") shell.open({ type: "item_new" });
    else if (id === "generate") shell.navigate("generator");
    else shell.navigate("import");
  };
  return (
    <Menu
      label={t("passwords.add.button")}
      title={`${t("passwords.add.button")} · Ctrl N`}
      align="end"
      sections={sections}
      onSelect={onSelect}
      data-testid="add-item-menu"
      triggerClassName="inline-flex h-13.5 items-center gap-2 rounded-pill bg-primary px-5 text-[14px] font-medium whitespace-nowrap text-primary-fg shadow-primary transition-opacity hover:opacity-90"
      trigger={
        <>
          <Icon name="plus" size={18} />
          {t("passwords.add.button")}
        </>
      }
    />
  );
}
