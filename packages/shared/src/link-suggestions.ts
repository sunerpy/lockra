// The link suggestions' rows as the lists show them: each suggestion with its login and its account,
// found by a search and filtered by level. The suggestions themselves are the core's
// (`link_suggestions`); this only narrows what the user looks through.
import {
  LINK_CONFIDENCES,
  type EntryView,
  type ItemView,
  type LinkConfidence,
  type LinkSuggestion,
} from "./schema";

/** Every level: the filter that leaves the rows as they are. */
export const ALL_LINK_LEVELS = "all";

/** A level to show, or {@link ALL_LINK_LEVELS}. */
export type LinkLevelFilter = LinkConfidence | typeof ALL_LINK_LEVELS;

/** Whether `value` (a filter chip's) is a level or {@link ALL_LINK_LEVELS}. */
export function isLinkLevelFilter(value: string): value is LinkLevelFilter {
  return value === ALL_LINK_LEVELS || LINK_CONFIDENCES.some((level) => level === value);
}

/** One suggestion with the login and the account it names. */
export interface LinkRow {
  suggestion: LinkSuggestion;
  item: ItemView;
  entry: EntryView;
}

/** The rows `query` finds (in the login's title, user name, email address and sites, or the
 *  account's service and account name), of `level`. */
export function filterLinkRows(
  rows: readonly LinkRow[],
  query: string,
  level: LinkLevelFilter,
): LinkRow[] {
  const q = query.trim().toLocaleLowerCase();
  return rows.filter(
    (row) =>
      (level === ALL_LINK_LEVELS || row.suggestion.confidence === level) &&
      (q === "" || searchText(row).includes(q)),
  );
}

/** How many rows each level has, in the levels' order; the levels without any are left out. */
export function linkLevelCounts(
  rows: readonly LinkRow[],
): { level: LinkConfidence; count: number }[] {
  return LINK_CONFIDENCES.map((level) => ({
    level,
    count: rows.filter((r) => r.suggestion.confidence === level).length,
  })).filter((l) => l.count > 0);
}

function searchText({ item, entry }: LinkRow): string {
  return [
    item.title,
    item.username,
    item.email,
    ...item.urls.map((u) => u.url),
    entry.issuer,
    entry.account,
  ]
    .join("\n")
    .toLocaleLowerCase();
}
