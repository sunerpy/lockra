// @vitest-environment node
// What the background takes from its pages: the scan's requests name nothing (the background acts
// on the scan it holds for the tab), and nothing else of their kind gets through.
import { popupMessage } from "./validate";

describe("the popup's scan requests", () => {
  it("are taken without anything they name", () => {
    for (const kind of ["scan", "scanned.copy", "scanned.fill", "scanned.link"])
      expect(popupMessage({ kind })).toEqual({ kind });
    // An id or a code from the page is dropped: only the background's own scan counts.
    expect(
      popupMessage({
        kind: "scanned.link",
        itemId: "5c0fe1a2-0b3c-4d5e-8f60-000000000001",
        entryId: "5c0fe1a2-0b3c-4d5e-8f60-000000000004",
      }),
    ).toEqual({ kind: "scanned.link" });
    expect(popupMessage({ kind: "scanned.copy", code: "123456" })).toEqual({
      kind: "scanned.copy",
    });
  });

  it("are no other kind", () => {
    for (const raw of [
      { kind: "scanned.delete" },
      { kind: "scanned" },
      { kind: "Scan" },
      "scan",
      null,
    ])
      expect(popupMessage(raw)).toBeNull();
  });
});
