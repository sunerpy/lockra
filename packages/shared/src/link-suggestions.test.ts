import {
  ALL_LINK_LEVELS,
  type LinkRow,
  filterLinkRows,
  isLinkLevelFilter,
  linkLevelCounts,
} from "./link-suggestions";
import { mockEntry, mockItemView } from "./mock-backend";
import type { LinkConfidence } from "./schema";

function row(
  title: string,
  fields: Parameters<typeof mockItemView>[1],
  issuer: string,
  account: string,
  confidence: LinkConfidence,
): LinkRow {
  const item = mockItemView(title, fields);
  const entry = mockEntry(issuer, account).view;
  return {
    item,
    entry,
    suggestion: {
      item_id: item.id,
      entry_id: entry.id,
      confidence,
      ambiguous: false,
      selected_by_default: confidence !== "low",
    },
  };
}

const rows = [
  row("GitHub", { username: "octocat" }, "GitHub", "octocat", "high"),
  row(
    "Console",
    { email: "root@acme.dev", urls: [{ url: "https://signin.aws.amazon.com", matching: "host" }] },
    "AWS",
    "",
    "medium",
  ),
  row("Steam", { username: "player-one" }, "Game", "player-one", "low"),
];
const titles = (found: LinkRow[]) => found.map((r) => r.item.title);

describe("filterLinkRows", () => {
  it("leaves every row without a search and with every level", () => {
    expect(titles(filterLinkRows(rows, "  ", ALL_LINK_LEVELS))).toEqual([
      "GitHub",
      "Console",
      "Steam",
    ]);
  });

  it("finds a row by its login's title, user name, email address or site", () => {
    expect(titles(filterLinkRows(rows, "git", ALL_LINK_LEVELS))).toEqual(["GitHub"]);
    expect(titles(filterLinkRows(rows, "PLAYER", ALL_LINK_LEVELS))).toEqual(["Steam"]);
    expect(titles(filterLinkRows(rows, "root@", ALL_LINK_LEVELS))).toEqual(["Console"]);
    expect(titles(filterLinkRows(rows, "amazon.com", ALL_LINK_LEVELS))).toEqual(["Console"]);
  });

  it("finds a row by its account's service or account name", () => {
    expect(titles(filterLinkRows(rows, "aws", ALL_LINK_LEVELS))).toEqual(["Console"]);
    expect(titles(filterLinkRows(rows, "game", ALL_LINK_LEVELS))).toEqual(["Steam"]);
    expect(filterLinkRows(rows, "nowhere", ALL_LINK_LEVELS)).toEqual([]);
  });

  it("keeps the rows of one level, with the search on top", () => {
    expect(titles(filterLinkRows(rows, "", "medium"))).toEqual(["Console"]);
    expect(titles(filterLinkRows(rows, "octo", "high"))).toEqual(["GitHub"]);
    expect(filterLinkRows(rows, "octo", "low")).toEqual([]);
  });
});

describe("isLinkLevelFilter", () => {
  it("takes the levels and every level, nothing else", () => {
    expect(["all", "high", "medium", "low", "none", ""].map(isLinkLevelFilter)).toEqual([
      true,
      true,
      true,
      true,
      false,
      false,
    ]);
  });
});

describe("linkLevelCounts", () => {
  it("counts the rows of each level there is, in the levels' order", () => {
    expect(linkLevelCounts([rows[2], rows[0], rows[0]].filter((r) => r !== undefined))).toEqual([
      { level: "high", count: 2 },
      { level: "low", count: 1 },
    ]);
    expect(linkLevelCounts([])).toEqual([]);
  });
});
