/**
 * Presses that behave as a desktop menu's (mirin's `pressOnRelease` and `passRightPress`, on a host
 * whose protocol line says them; an older one is not told of either, and menus work as before):
 *
 * - every row of a menu or a list chooses on a release over it, though the press began elsewhere:
 *   hold the right button on a page, move onto a row of the menu it opened, let go. A plain click
 *   never chooses the row that opened under the pointer (mirin asks for some travel first);
 * - a menu's outside closes on a right press and hands the press on to what is under it, once the
 *   menu is gone from the tree: one right press closes a menu and opens the next one there, over a
 *   page or the shell. A page's menu is answered as the outside hears the press, before the press
 *   reaches the page (Chrome shows no second menu while one is out).
 *
 * Spread onto a `<View>` (`{...CHOOSE_ON_RELEASE}`): an `@mirinjs/metal` from before them neither
 * types nor sends them, and the shell still builds and runs with it.
 */
export const CHOOSE_ON_RELEASE = { pressOnRelease: true } as const;
export const PASS_RIGHT_PRESS = { passRightPress: true } as const;
