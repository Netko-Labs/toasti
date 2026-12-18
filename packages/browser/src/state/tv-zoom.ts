/**
 * How large pages start on a TV (docs/decisions.md, "Toasti on a TV"): a screen across the room
 * shows a page at 150 % unless the person set another (`tvZoom`, docs/settings.md). It is Chrome's
 * own default zoom, written to its preferences before it starts (`startup.ts`,
 * `prepareDefaultZoom`): a size the person picked for a site (the menu's Smaller and Larger) is
 * Chrome's to keep, and a site set back to 100 % stays there.
 */

/** The sizes the setting takes: Chrome's own steps from 100 % to 200 %. */
export const TV_ZOOMS: readonly number[] = [100, 125, 150, 175, 200];
