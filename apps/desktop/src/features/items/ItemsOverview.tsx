// The detail column of the passwords page while no login is selected: how many logins there are,
// how many have a code, the favourites and the groups; the link suggestions while the core has some
// (the tools' dialog, opened from here too); and the logins used last, or added last while none was
// ever used, each a click away from its details.
import { type ItemView, itemAccount, itemGroups, itemName } from "@lockra/shared";
import {
  Button,
  Card,
  DetailSection,
  EntryAvatar,
  Icon,
  KeyValueRow,
  cx,
  useT,
  useUiState,
} from "@lockra/ui";
import { useMemo } from "react";
import { THIN_SCROLLBAR } from "./ItemDetail";

/** How many logins the recent list shows. */
const RECENT = 6;

export interface ItemsOverviewProps {
  /** Every login, whatever the filters. */
  items: readonly ItemView[];
  /** The core's link suggestions; the line shows only above zero. */
  suggestions: number;
  /** Opens the page's link suggestions dialog. */
  onShowLinks: () => void;
  /** Selects a login: the detail pane shows it. */
  onSelect: (id: string) => void;
}

export function ItemsOverview({ items, suggestions, onShowLinks, onSelect }: ItemsOverviewProps) {
  const t = useT();
  const { entries } = useUiState();
  const facts = useMemo(() => {
    const codes = new Set(entries.map((e) => e.id));
    return [
      { key: "logins", label: t("passwords.overview.logins"), value: items.length },
      {
        key: "with-code",
        label: t("passwords.overview.withCode"),
        // A login linked to an account since deleted has no code.
        value: items.filter((i) => i.totp_entry !== null && codes.has(i.totp_entry)).length,
      },
      {
        key: "favorites",
        label: t("passwords.overview.favorites"),
        value: items.filter((i) => i.favorite).length,
      },
      { key: "groups", label: t("passwords.overview.groups"), value: itemGroups(items).length },
    ];
  }, [items, entries, t]);
  const recent = useMemo(() => {
    // Sorted copies: `toSorted` is ES2023, past the ES2022 lib kept for older macOS.
    const used = items
      .filter((i) => i.last_used_at_ms !== null)
      // oxlint-disable-next-line unicorn/no-array-sort
      .sort((a, b) => (b.last_used_at_ms ?? 0) - (a.last_used_at_ms ?? 0));
    if (used.length > 0) return { added: false, items: used.slice(0, RECENT) };
    // oxlint-disable-next-line unicorn/no-array-sort
    const added = [...items].sort((a, b) => b.created_at_ms - a.created_at_ms);
    return { added: true, items: added.slice(0, RECENT) };
  }, [items]);
  const title = t("passwords.overview.title");
  return (
    <Card
      padding="none"
      className={cx("h-full overflow-y-auto p-4", THIN_SCROLLBAR)}
      data-testid="items-overview">
      <div role="region" aria-label={title}>
        <h2 className="text-[18px] leading-tight font-semibold text-fg">{title}</h2>
        <div className="mt-3 flex flex-col divide-y divide-border">
          {facts.map((fact) => (
            <KeyValueRow key={fact.key} label={fact.label} data-testid={`overview-${fact.key}`}>
              <span className="mono">{fact.value}</span>
            </KeyValueRow>
          ))}
        </div>
        {suggestions > 0 && (
          <div
            className="mt-4 flex items-center gap-2 rounded-10 bg-inset py-2 pr-2 pl-3"
            data-testid="overview-links">
            <Icon name="link" size={16} className="shrink-0 text-fg-muted" />
            <span className="min-w-0 flex-1 truncate text-[13px] text-fg">
              {t("passwords.overview.links", { n: suggestions })}
            </span>
            <Button size="sm" variant="outline" onClick={onShowLinks}>
              {t("passwords.overview.linksView")}
            </Button>
          </div>
        )}
        <div className="mt-4">
          <DetailSection
            title={t(
              recent.added ? "passwords.overview.recentAdded" : "passwords.overview.recent",
            )}>
            {recent.items.length === 0 ? (
              <p className="py-2 text-[13px] text-fg-muted">{t("passwords.overview.noRecent")}</p>
            ) : (
              recent.items.map((item) => {
                const name = itemName(item);
                const account = itemAccount(item);
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => onSelect(item.id)}
                    data-testid="overview-recent"
                    className="flex min-h-11 w-full min-w-0 items-center gap-2.5 rounded-6 px-1.5 py-1.5 text-left outline-none transition-colors hover:bg-inset focus-visible:bg-inset">
                    <EntryAvatar
                      issuer={name}
                      account={account}
                      color={item.color}
                      mark={item.mark}
                      size={24}
                    />
                    <span className="min-w-0 truncate text-[14px] font-medium text-fg" title={name}>
                      {name}
                    </span>
                    {account !== "" && (
                      <span
                        className="ml-auto min-w-0 truncate pl-2 text-right text-[12.5px] text-fg-muted"
                        title={account}>
                        {account}
                      </span>
                    )}
                  </button>
                );
              })
            )}
          </DetailSection>
        </div>
        <p className="mt-4 text-[12.5px] text-fg-muted">{t("passwords.detail.emptyBody")}</p>
      </div>
    </Card>
  );
}
