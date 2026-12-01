// The few icons the inline frame draws without React: the paths of @lockra/ui's `Icon` (24 grid,
// 1.75 stroke, round caps), checked against it by avatar.test.tsx.
export const ICONS = {
  x: "M6 6l12 12M18 6 6 18",
  refresh: "M20 12a8 8 0 1 1-2.3-5.7M20 4v5h-5",
  copy: "M9 9h10v10H9zM5 15V5h10",
  check: "M5 12l5 5L20 7",
  info: "M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM12 11v5M12 8h.01",
  alert: "M12 3 2 21h20zM12 10v5M12 18h.01",
  eye: "M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12zM12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6z",
  eyeOff:
    "M3 3l18 18M10.6 5.1A10.6 10.6 0 0 1 12 5c6 0 10 7 10 7a17.6 17.6 0 0 1-3.2 3.9M6.6 6.6C3.8 8.4 2 12 2 12s4 7 10 7a9.7 9.7 0 0 0 5.4-1.6M9.9 9.9a3 3 0 0 0 4.2 4.2",
  dice: "M5 3h14a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2zM8 8h.01M16 8h.01M12 12h.01M8 16h.01M16 16h.01",
  lock: "M6 11h12v9H6zM9 11V7a3 3 0 0 1 6 0v4",
  search: "M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14zM20 20l-4-4",
  trash: "M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v6M14 11v6",
  key: "M15 3a6 6 0 1 0 0 12 6 6 0 0 0 0-12zM9.5 14.5 3 21M6 18l2 2M4 20l2 2",
} as const;

export type IconName = keyof typeof ICONS;

const SVG = "http://www.w3.org/2000/svg";

/** An icon as SVG, its colour `currentColor`. */
export function icon(doc: Document, name: IconName, size: number, className = ""): SVGSVGElement {
  const svg = doc.createElementNS(SVG, "svg");
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("width", String(size));
  svg.setAttribute("height", String(size));
  svg.setAttribute("fill", "none");
  svg.setAttribute("stroke", "currentColor");
  svg.setAttribute("stroke-width", "1.75");
  svg.setAttribute("stroke-linecap", "round");
  svg.setAttribute("stroke-linejoin", "round");
  svg.setAttribute("aria-hidden", "true");
  if (className) svg.setAttribute("class", className);
  const path = doc.createElementNS(SVG, "path");
  path.setAttribute("d", ICONS[name]);
  svg.append(path);
  return svg;
}

/** The paths of @lockra/ui's `Logo` (the app icon's lock; checked against it by avatar-look.test.tsx). */
const LOGO = {
  shackle: "M36 63 V33.5 C36 24.5 37 23.5 46 23.5 H54 C63 23.5 64 24.5 64 33.5 V63",
  glass:
    "M39 43 H61 C75.4 43 77 44.6 77 59 V65 C77 79.4 75.4 81 61 81 H39 C24.6 81 23 79.4 23 65 V59 C23 44.6 24.6 43 39 43 Z",
  outside:
    "M0 0 H100 V100 H0 Z M39 43 C24.6 43 23 44.6 23 59 V65 C23 79.4 24.6 81 39 81 H61 C75.4 81 77 79.4 77 65 V59 C77 44.6 75.4 43 61 43 Z",
  belowTop:
    "M0 0 H100 V100 H0 Z M39 45.5 C24.6 45.5 23 47.1 23 61.5 V67.5 C23 81.9 24.6 83.5 39 83.5 H61 C75.4 83.5 77 81.9 77 67.5 V61.5 C77 47.1 75.4 45.5 61 45.5 Z",
} as const;

/** `Logo`'s small sizes: the glass's edge one CSS pixel, the core's light `--logo-light-small`. */
const LOGO_SMALL = 28;

let logoCount = 0;

function el(
  doc: Document,
  tag: string,
  attrs: Record<string, string>,
  ...children: Element[]
): SVGElement {
  const e = doc.createElementNS(SVG, tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
  e.append(...children);
  return e;
}

/** The in-app logo (@lockra/ui `Logo`): the glass lock on the theme's card, its colours the theme's
 *  `--logo-*` roles; every call has its own ids, so several frames' logos in a page never share one. */
export function logo(doc: Document, size: number): HTMLSpanElement {
  logoCount += 1;
  const id = `lk-logo-x${logoCount}-`;
  const url = (name: string) => `url(#${id}${name})`;
  const small = size <= LOGO_SMALL;
  const box = doc.createElement("span");
  box.setAttribute("aria-hidden", "true");
  box.className = "inline-flex shrink-0 overflow-hidden rounded-[22%] bg-surface hairline panel";
  box.style.width = `${size}px`;
  box.style.height = `${size}px`;
  const stop = (offset: string, opacity?: string) =>
    el(doc, "stop", {
      offset,
      "stop-color": "currentColor",
      ...(opacity ? { "stop-opacity": opacity } : {}),
    });
  const user = { gradientUnits: "userSpaceOnUse" };
  const svg = el(
    doc,
    "svg",
    {
      viewBox: "0 0 100 100",
      width: "100%",
      height: "100%",
      "aria-hidden": "true",
      focusable: "false",
    },
    el(
      doc,
      "defs",
      {},
      el(doc, "clipPath", { id: `${id}glass` }, el(doc, "path", { d: LOGO.glass })),
      el(doc, "clipPath", { id: `${id}outside` }, el(doc, "path", { d: LOGO.outside })),
      el(doc, "clipPath", { id: `${id}below-top` }, el(doc, "path", { d: LOGO.belowTop })),
      el(
        doc,
        "linearGradient",
        { id: `${id}legs`, x1: "0", y1: "43", x2: "0", y2: "60", ...user, class: "text-logo-blue" },
        stop("0", "0.45"),
        stop("1", "0"),
      ),
      el(
        doc,
        "radialGradient",
        { id: `${id}glow`, cx: "50", cy: "62", r: "17", ...user, class: "text-logo-blue" },
        stop("0", "0.3"),
        stop("1", "0"),
      ),
      el(
        doc,
        "radialGradient",
        {
          id: `${id}heart`,
          "data-part": "heart-light",
          cx: "50",
          cy: "62",
          r: "3.6",
          ...user,
          class: small ? "text-logo-light-small" : "text-logo-light",
        },
        stop("0"),
        stop("1", "0"),
      ),
      el(
        doc,
        "linearGradient",
        {
          id: `${id}top-light`,
          x1: "0",
          y1: "43",
          x2: "0",
          y2: "45.5",
          ...user,
          class: "text-logo-light",
        },
        stop("0", "0.7"),
        stop("1", "0"),
      ),
    ),
    el(
      doc,
      "g",
      { "clip-path": url("outside") },
      el(doc, "path", {
        "data-part": "shackle",
        d: LOGO.shackle,
        fill: "none",
        "stroke-width": "9.5",
        "stroke-linecap": "round",
        class: "stroke-logo-blue",
      }),
    ),
    el(doc, "path", { "data-part": "glass", d: LOGO.glass, class: "fill-logo-glass" }),
    el(
      doc,
      "g",
      { "clip-path": url("glass") },
      el(doc, "path", {
        "data-part": "legs",
        d: LOGO.shackle,
        fill: "none",
        stroke: url("legs"),
        "stroke-width": "9.5",
        "stroke-linecap": "round",
      }),
    ),
    el(
      doc,
      "g",
      { "clip-path": url("glass") },
      el(doc, "path", {
        "data-part": "rim",
        d: LOGO.glass,
        fill: "none",
        "stroke-width": small ? (200 / (size - 2)).toFixed(2) : "2.6",
        "stroke-opacity": small ? "0.85" : "0.55",
        class: "stroke-logo-blue",
      }),
      el(doc, "circle", { cx: "50", cy: "62", r: "17", fill: url("glow") }),
    ),
    el(doc, "circle", {
      "data-part": "core",
      cx: "50",
      cy: "62",
      r: "6.5",
      class: "fill-logo-blue",
    }),
    el(doc, "circle", { "data-part": "heart", cx: "50", cy: "62", r: "3.6", fill: url("heart") }),
    el(
      doc,
      "g",
      { "clip-path": url("below-top") },
      el(doc, "path", { d: LOGO.glass, fill: url("top-light") }),
    ),
  );
  box.append(svg);
  return box;
}
