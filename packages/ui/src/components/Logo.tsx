import { useId } from "react";
import { cx } from "../cx";

export interface LogoProps {
  /** Rendered width and height in px. */
  size?: number;
  className?: string;
  /** Accessible name; omit for a purely decorative mark next to the product name. */
  label?: string;
}

/** The app icon's lock on the 100 grid (apps/desktop/src-tauri/icons/icon.svg, written by
 *  scripts/logo/sources.py, which prints these with `--paths`). The extension's inline frame draws the
 *  same (apps/extension/src/shared/icons.ts, checked against this component). */
export const LOGO_PATHS = {
  /** The shackle's centre line, stroked 9.5 wide. */
  shackle: "M36 63 V33.5 C36 24.5 37 23.5 46 23.5 H54 C63 23.5 64 24.5 64 33.5 V63",
  /** The glass: a squircle slab. */
  glass:
    "M39 43 H61 C75.4 43 77 44.6 77 59 V65 C77 79.4 75.4 81 61 81 H39 C24.6 81 23 79.4 23 65 V59 C23 44.6 24.6 43 39 43 Z",
  /** Everything but the glass: the shackle shows whole only there. */
  outside:
    "M0 0 H100 V100 H0 Z M39 43 C24.6 43 23 44.6 23 59 V65 C23 79.4 24.6 81 39 81 H61 C75.4 81 77 79.4 77 65 V59 C77 44.6 75.4 43 61 43 Z",
  /** Everything but the glass moved 2.5 down: the light along the glass's top edge. */
  belowTop:
    "M0 0 H100 V100 H0 Z M39 45.5 C24.6 45.5 23 47.1 23 61.5 V67.5 C23 81.9 24.6 83.5 39 83.5 H61 C75.4 83.5 77 81.9 77 67.5 V61.5 C77 47.1 75.4 45.5 61 45.5 Z",
} as const;

/** At this size and below the glass's edge is about one CSS pixel and the core's light takes
 *  `--logo-light-small` (solid blue on the light themes): review of 2026-12-01. */
export const LOGO_SMALL = 28;

/** The app mark inside the app: 晶核 · 澄空 (the owner's choice 2026-12-01), the app icon's lock
 *  without its tile, on the theme's own card (frosted in 澄空, paper in 墨白, a dark card at night; option
 *  B of 2026-10-11). A shackle in the theme's logo blue stands behind a squircle of glass
 *  (`--logo-glass`), its legs fading as they go deeper in; the core lit at the glass's centre is the
 *  secret only this device opens. Colours are the theme's `--logo-*` roles, never the accent. */
export function Logo({ size = 24, className, label }: LogoProps) {
  const id = `lk-logo-${useId().replaceAll(/[^A-Za-z0-9_-]/g, "")}-`;
  const small = size <= LOGO_SMALL;
  const url = (name: string) => `url(#${id}${name})`;
  return (
    <span
      data-testid="app-logo"
      role={label ? "img" : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : true}
      style={{ width: size, height: size }}
      className={cx(
        "inline-flex shrink-0 overflow-hidden rounded-[22%] bg-surface hairline panel",
        className,
      )}>
      <svg viewBox="0 0 100 100" width="100%" height="100%" aria-hidden focusable="false">
        <defs>
          <clipPath id={`${id}glass`}>
            <path d={LOGO_PATHS.glass} />
          </clipPath>
          <clipPath id={`${id}outside`}>
            <path d={LOGO_PATHS.outside} />
          </clipPath>
          <clipPath id={`${id}below-top`}>
            <path d={LOGO_PATHS.belowTop} />
          </clipPath>
          <linearGradient
            id={`${id}legs`}
            x1="0"
            y1="43"
            x2="0"
            y2="60"
            gradientUnits="userSpaceOnUse"
            className="text-logo-blue">
            <stop offset="0" stopColor="currentColor" stopOpacity="0.45" />
            <stop offset="1" stopColor="currentColor" stopOpacity="0" />
          </linearGradient>
          <radialGradient
            id={`${id}glow`}
            cx="50"
            cy="62"
            r="17"
            gradientUnits="userSpaceOnUse"
            className="text-logo-blue">
            <stop offset="0" stopColor="currentColor" stopOpacity="0.3" />
            <stop offset="1" stopColor="currentColor" stopOpacity="0" />
          </radialGradient>
          <radialGradient
            id={`${id}heart`}
            data-part="heart-light"
            cx="50"
            cy="62"
            r="3.6"
            gradientUnits="userSpaceOnUse"
            className={small ? "text-logo-light-small" : "text-logo-light"}>
            <stop offset="0" stopColor="currentColor" />
            <stop offset="1" stopColor="currentColor" stopOpacity="0" />
          </radialGradient>
          <linearGradient
            id={`${id}top-light`}
            x1="0"
            y1="43"
            x2="0"
            y2="45.5"
            gradientUnits="userSpaceOnUse"
            className="text-logo-light">
            <stop offset="0" stopColor="currentColor" stopOpacity="0.7" />
            <stop offset="1" stopColor="currentColor" stopOpacity="0" />
          </linearGradient>
        </defs>
        <g clipPath={url("outside")}>
          <path
            data-part="shackle"
            d={LOGO_PATHS.shackle}
            fill="none"
            strokeWidth="9.5"
            strokeLinecap="round"
            className="stroke-logo-blue"
          />
        </g>
        <path data-part="glass" d={LOGO_PATHS.glass} className="fill-logo-glass" />
        <g clipPath={url("glass")}>
          <path
            data-part="legs"
            d={LOGO_PATHS.shackle}
            fill="none"
            stroke={url("legs")}
            strokeWidth="9.5"
            strokeLinecap="round"
          />
        </g>
        <g clipPath={url("glass")}>
          {/* Clipped to the glass, so half of the stroke shows: one CSS pixel when small (the drawing is
              size - 2 px wide inside the card's 1 px edge). */}
          <path
            data-part="rim"
            d={LOGO_PATHS.glass}
            fill="none"
            strokeWidth={small ? (200 / (size - 2)).toFixed(2) : "2.6"}
            strokeOpacity={small ? "0.85" : "0.55"}
            className="stroke-logo-blue"
          />
          <circle cx="50" cy="62" r="17" fill={url("glow")} />
        </g>
        <circle data-part="core" cx="50" cy="62" r="6.5" className="fill-logo-blue" />
        <circle data-part="heart" cx="50" cy="62" r="3.6" fill={url("heart")} />
        <g clipPath={url("below-top")}>
          <path d={LOGO_PATHS.glass} fill={url("top-light")} />
        </g>
      </svg>
    </span>
  );
}
