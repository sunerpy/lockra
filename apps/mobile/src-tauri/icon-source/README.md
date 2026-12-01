# The phone app's icon

The Lockra app icon (`apps/desktop/src-tauri/icons/icon.svg`: 晶核 · 澄空, the glass lock on a pale
azure tile) as the Android launcher icon. `scripts/logo/sources.py` writes these sources from the
mark's one geometry; regenerate every density after changing them:

```bash
cd apps/mobile && pnpm exec tauri icon src-tauri/icon-source/icon.json
```

The command writes `src-tauri/gen/android/app/src/main/res/mipmap-*` (the adaptive icon with its
foreground, background and monochrome layers, and the plain icons) and `src-tauri/icons/`. The phone
app uses `src-tauri/icons/icon.png` only: delete the desktop and iOS icons it writes beside it.

- `lockra.svg`: the whole mark.
- `lockra-background.svg`: the tile's pale azure gradient, full bleed; the launcher masks the shape.
- `lockra-foreground.svg`, `lockra-monochrome.svg`: the lock alone, at 0.68, so that it takes two
  thirds of the launcher's visible 72 dp and stays inside the 66 dp safe circle of the 108 dp canvas
  (the generator draws an SVG canvas whole, so the scale lives in the sources). The monochrome layer
  cuts the core out of the glass with a reversed subpath (no mask: it cuts in every renderer).
- `icon.json`: `bg_color` is for iOS only (not shipped).
