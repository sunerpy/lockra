// The extension's avatar colours and letters are the app's (EntryAvatar), and its plain-DOM icons
// draw the app's paths.
import { Icon, Logo, autoColor as appColor, initial as appInitial } from "@lockra/ui";
import { render } from "@testing-library/react";
import { AUTO_COLORS, autoColor, initial } from "./avatar-look";
import { ICONS, icon, logo } from "./icons";

describe("avatars", () => {
  it("take the app's colour and letter for a name", () => {
    const names = [
      "GitHub",
      "github",
      "招商银行",
      "Bank of Example",
      "",
      "  spaced  ",
      "😀 emoji",
      "Ünïcode",
      "a",
      "zz-top",
    ];
    expect(names.map((n) => autoColor(n, "alice"))).toEqual(names.map((n) => appColor(n, "alice")));
    expect(names.map((n) => initial(n, "alice"))).toEqual(names.map((n) => appInitial(n, "alice")));
    expect(AUTO_COLORS).not.toContain("gray");
  });
});

describe("icons", () => {
  it("draw the paths of the app's Icon", () => {
    for (const name of Object.keys(ICONS) as (keyof typeof ICONS)[]) {
      const { container, unmount } = render(<Icon name={name} />);
      expect({
        name,
        d: icon(document, name, 16).querySelector("path")?.getAttribute("d"),
      }).toEqual({
        name,
        d: container.querySelector("path")?.getAttribute("d"),
      });
      unmount();
    }
  });
});

/** Every element in document order with its attributes sorted, the ids (and the references to them)
 *  reduced to their own names, so two drawings compare whatever their instance prefix. */
function shape(root: Element): string[] {
  const prefixes = [...root.querySelectorAll("[id]")].map((e) => e.id.replace(/[a-z-]+$/, ""));
  const plain = (value: string) => prefixes.reduce((v, p) => (p ? v.replaceAll(p, "") : v), value);
  return [root, ...root.querySelectorAll("*")].map(
    (e) =>
      `${e.tagName.toLowerCase()} ${[...e.attributes]
        .map((a) => `${a.name}=${plain(a.value)}`)
        .toSorted()
        .join(" ")}`,
  );
}

describe("logo", () => {
  it.each([18, 20, 28, 48])("draws the app's Logo at %i px", (size) => {
    const { container, unmount } = render(<Logo size={size} />);
    const app = container.querySelector('[data-testid="app-logo"]');
    if (!app) throw new Error("no app logo");
    const mine = logo(document, size);
    expect(shape(mine).slice(1)).toEqual(shape(app).slice(1));
    expect(mine.className).toBe(app.className);
    expect([mine.style.width, mine.style.height]).toEqual([`${size}px`, `${size}px`]);
    expect(mine.getAttribute("aria-hidden")).toBe("true");
    unmount();
  });

  it("gives every frame's logo its own ids", () => {
    const [a, b] = [logo(document, 20), logo(document, 20)];
    const ids = (e: Element) => [...e.querySelectorAll("[id]")].map((x) => x.id);
    expect(ids(a).length).toBeGreaterThan(0);
    expect(ids(a).filter((id) => ids(b).includes(id))).toEqual([]);
    for (const e of [a, b]) {
      const refs = [...e.outerHTML.matchAll(/url\(#([^)]+)\)/g)].map((m) => m[1]);
      for (const ref of refs) expect(ids(e)).toContain(ref);
    }
  });
});
