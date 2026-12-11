# Settings

What Toasti keeps between runs, and the sidebar's glass it keeps there.

## The file

One JSON file, read once at start and written a moment (400 ms) after the
last change, whole, through a temporary file renamed over it
(`packages/browser/src/settings.ts`). Nothing else is kept yet.

| Platform | Path |
| --- | --- |
| Linux | `$XDG_CONFIG_HOME/toasti/settings.json` (`~/.config/toasti/settings.json` when it is unset or not absolute) |
| macOS | `~/Library/Application Support/Toasti/settings.json` |
| Windows | `%APPDATA%\Toasti\settings.json` |

`TOASTI_SETTINGS` names another file (a clean run, tests).

```json
{
  "version": 1,
  "theme": "system",
  "glass": { "on": true, "tint": "auto", "opacity": null, "blur": "regular" },
  "sidebar": "pinned"
}
```

- `theme`: `system` (follows the desktop), `light` or `dark`. `--light` and
  `--dark` keep one for that run only: the file keeps its theme until the
  person picks one in the command bar.
- `glass`: the sidebar's glass (below). `opacity` is a percent, 35 to 95, or
  `null` for the tint's own default.
- `sidebar`: `pinned` or `hidden` (a sidebar floating out when Toasti quits
  is kept as hidden).

A missing, unreadable or broken file gives the defaults; a field that is
wrong gives its default and the rest is kept. Unknown fields are dropped on
the next write.

## The session

Which Space each of Chrome's tabs is in is kept beside the settings, in
`session.json` (`TOASTI_SESSION` names another file), written the same
way a moment after each change of the tabs or Spaces
(`packages/browser/src/state/session.ts`). Chrome keeps the tabs
themselves and restores them (`docs/bridge.md`, "Session restore"); its tab
ids change every run, so the shell keeps addresses and matches the
restored tabs to them, in order.

```json
{
  "version": 1,
  "space": "work",
  "tabs": [
    { "url": "https://example.com/", "space": "work" },
    { "url": "https://docs.example/", "space": "dashi" }
  ]
}
```

- `space`: the Space shown at the last save.
- `tabs`: every tab, Space by Space, each Space's tabs in Chrome's order.
  A tab whose Space no longer exists, or whose address no kept tab has,
  joins the Space being shown.

The file is first written once Chrome's tabs are in, so a start never
saves an empty session over the last one. The Spaces themselves (their
names and colors) are the Spaces model's and are kept with it; `space`
names them by id.

## The sidebar's glass

The palette button at the right end of the Spaces row, or the command bar's
"Customize sidebar", opens the "Sidebar glass" panel (the glass mockup,
https://claude.ai/artifact/1i2JxRpcfxWrVFRWWk6gRz, `GlassTint`). Escape or a
press outside closes it. Every change applies at once.

- **Frosted glass**: on, the window's background (the pinned sidebar and
  the gutter) is the compositor's glass, what is behind the window
  blurred, with the tint laid over it (a translucent fill under everything
  else: mirin paints no background on a material view while the
  compositor draws it). The surfaces that float over the page inside the
  window (the sidebar floating out, the command bar, this panel) can't be
  blurred: the compositor blurs only what is behind the window, not what
  the window draws, so a pane there showed the page sharp through a thin
  tint. They are an opaque frost instead (`glass.ts`, `floatingLook`): the
  color the tint at its opacity comes out as over the blurred backdrop
  (the compositor's `tone` of it, or the base colors below), so they read
  as the pinned sidebar's frost, and their words keep their contrast
  whatever the page shows. Off, they are all solid: Auto, White and Graphite as
  that color (Auto is White in Light and Graphite in Dark), a colored tint
  mixed 35% into the theme's base (`#E9E9EA` in Light, `#202022` in Dark).
  Where no compositor draws glass (macOS, Windows, other Linux desktops, or
  before Dashi says it does), the solid look shows too.
- **Tint**: Auto, White `#FFFFFF`, Graphite `#1C1C1E`, Kombu `#4A9A7E`, Mizu
  `#3D7AB0`, Ume `#D0596F`, Broth `#E5B13F`. A new tint starts at its own
  opacity: 58% for the neutral ones in Light, 62% in Dark, 40% for a color.
- **Opacity**: 35 to 95%. Below 35% the backdrop, not the tint, would decide
  whether the words read (Zen keeps its window's alpha at 0.35 or more too;
  the idea only, Zen is MPL and no code is taken).
- **Blur**: Light, Medium, Strong, the glass levels `thin`, `regular` and
  `thick`, for the window's background. The command bar and the panel take
  18 points more of the tint (92% at most).

### Contrast

Words on the glass take dark or light ink by contrast against the color the
surface comes out as, not by the theme (`glass.ts`, `inkFor`): the tint at
its opacity over a neutral standing in for the blurred backdrop (the base
colors above), or the solid color. The softer pair (`#1F2321` and `#545852`
dark, `#ECECEE` and `#A4A4AA` light) is kept where it reads; otherwise the
ink is moved toward black or white until body text keeps 4.5:1 and
secondary text 3:1, and where even pure white or black of that side can't,
the other side is taken (one of the two always keeps 4.58:1). The fields,
the active tab and the command bar's selected row follow the ink. The page
keeps the plain theme. `test/glass.test.ts` checks every tint in Light and
Dark at both ends of the slider, frosted and solid, on the sidebar and the
raised surfaces.

### On Dashi

Dashi's compositor tints each glass level itself (`dashi_glass_v1`; the
levels' tints are near-neutral greys with a least alpha of 0.42 to 0.72) and
raises that tint where its own ink needs it (the plain floor). Toasti's tint
lies over that. A neutral level without the compositor's tint and floor
(blur, saturation, rim and keel only, as an app's plain blur region gets)
would let the opacity slider and the colored tints show as chosen; that is
Dashi's to add.
