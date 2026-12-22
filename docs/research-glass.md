# Glass whose words always read: what Zen and Arc teach

Checked 2026-12-16, for the sidebar's colour panel. Zen is MPL-2.0: ideas
only, no code taken. Sources at the end.

## Zen

**How it picks the text colour.** Zen's theme picker
(`ZenGradientGenerator.mjs`) decides dark or light words by WCAG contrast
against **the theme colour itself** where the window can be transparent
(macOS, Windows Mica, Linux behind a pref), and against that colour over a
fixed underlay elsewhere (`shouldBeDarkMode`). The backdrop never enters
it. A pref (`zen.theme.dark-mode-bias`) nudges the choice toward light
words on transparent windows. Words are drawn at 90% opacity, tinted 14%
toward the colour. [1]

**What it limits.** The window's colour layer never goes under alpha 0.35
(`kMinWindowAlpha`), and its alpha follows the slider squared. At the top
of the slider it mixes up to 18% of the underlay back into the colour,
because "the gradient reads as a slab of the accent, which is where text
on it runs out of contrast". HEX entry is hidden behind
`zen.theme.gradient.show-custom-colors` [1, 7], and Zen has said it has "no
plans to implement HEX into the theme picker" [8]; the picker couldn't reach
light colours at all for a while [7].

**What goes wrong, by platform.**

- *Linux*: there is no compositor material under a transparent window.
  With `zen.widget.linux.transparency`, a light theme went fully
  transparent and its dark words sat on a dark wallpaper (#15334) [2]; Zen
  now paints white at 40% there. Contrast also broke with some colours in
  dark/light mode, worked around by forcing `ui.systemUsesDarkTheme` (#9955)
  [3]. Black words on black after GPU resets (#10835) [4].
- *Windows*: acrylic sidebar without blur: the page shows through, sharp,
  under the sidebar's words, with no setting for opacity or blur (#15834,
  better in 1.23.2b) [5]. Low contrast on the tab bar with almost every
  colour, fixed by forcing the light theme (#8187) [6].
- *macOS*: the toolbar went transparent and hard to read on an M3 [9];
  vibrancy only while the window has focus, grey otherwise [10]; tab words
  unreadable after the system switched light/dark until the theme is
  edited or Zen restarts: the ink was computed once and went stale
  (#13306) [11].
- *Everywhere*: the automatic text colour is "too aggressive": black words
  until the colour is very dark, and people want to choose (#9228) [12];
  the default dark theme's words (`#d0d0d0`) look inactive (#13084) [13].

**What users do.** Force the light or dark theme by hand [6], set hidden
prefs (`ui.systemUsesDarkTheme`, `show-custom-colors`) [3, 7], turn the
acrylic prefs off [5], re-open the theme editor after a mode switch [11],
or install mods ("Transparent Zen") whose transparency leaks past
uninstall [14].

## Arc

Arc lets each Space pick a colour, but light, dark or automatic is one
choice for all Spaces, made with the sun, moon and stars in the theme
picker: the words follow the mode the person picks, not a contrast sum over
the colour [15]. (Arc's own documentation doesn't describe its contrast
handling; this is from a third-party reference.)

## What Toasti takes

1. **Judge the worst backdrop, not the tint or a mean.** Zen's choice
   against the colour alone is why its words vanish over a dark wallpaper
   or a white page. Toasti reads the ink against the tint over black and
   over white at the opacity drawn; every backdrop, photo or pattern, lies
   between. `tone` only leans the choice where both sides read.
2. **A floor per colour, not one alpha.** Zen's single 0.35 is too thin for
   deep colours and needlessly thick for light ones. Toasti's slider starts
   at the colour's own floor: the lowest opacity at which black or white
   words keep 4.5:1 over both extremes (`docs/settings.md`, the table).
3. **Unconfirmed blur means denser.** Zen #15834 is a sidebar without blur.
   Toasti counts the blur as present only when the compositor says the
   blurred backdrop's `tone`; otherwise the backdrop's edges seen through the
   glass are kept under 2:1 too.
4. **The colour stays the person's.** Change the ink first, then the
   opacity's low end, then a local backing under words (the selected row,
   for the few colours whose white lift would break them). Never recolour
   the app, never outline words (the owner rejected that once).
5. **Never stale.** The ink is worked out on every change of colour,
   opacity, theme and `tone`, not once (Zen #13306).
6. **Any colour, HEX included, light ones too** (Zen #6148), and the panel
   itself solid, so its own words read whatever the glass shows.

The [current floors](settings.md#words-that-read-on-any-backdrop) range from
52–94% for the palette and the themes. Match light and dark has floors of 48% by day
and 59% after dark (73% and 80% while the blur isn't
confirmed). Zen keeps more transparency and, by its issues, loses the words.

## Sources

1. Zen, `src/zen/spaces/ZenGradientGenerator.mjs` at 3d88791f3e (2026-12-15),
   https://github.com/zen-browser/desktop/blob/main/src/zen/spaces/ZenGradientGenerator.mjs
2. https://github.com/zen-browser/desktop/issues/15334
3. https://github.com/zen-browser/desktop/issues/9955
4. https://github.com/zen-browser/desktop/issues/10835
5. https://github.com/zen-browser/desktop/issues/15834
6. https://github.com/zen-browser/desktop/issues/8187
7. https://github.com/zen-browser/desktop/issues/6148
8. https://piunikaweb.com/2026/06/23/zen-browser-no-hex-color-picker/
9. https://support.mozilla.org/mk/questions/1572950
10. https://github.com/hmmhmmhm/zen-transparency-patch
11. https://github.com/zen-browser/desktop/issues/13306
12. https://github.com/zen-browser/desktop/issues/9228
13. https://github.com/zen-browser/desktop/issues/13084
14. https://addons.mozilla.org/firefox/addon/transparent-zen/
15. https://carlesandres.vercel.app/reference/arc-browser-dark-mode-override
