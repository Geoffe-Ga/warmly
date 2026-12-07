/**
 * The app's own icons: the only images the service worker may cache.
 *
 * The precache list in `sw.js` names files without a leading slash, and
 * an address in Cache Storage has one, so the pattern allows both.
 */
export const OWN_ICON = /^\/?(icon-[a-z0-9-]+|apple-touch-icon)\.png$/;

/**
 * The app's own fonts (`src/fonts/`): the only fonts the service worker
 * may cache. The build puts them in `assets/` with a content hash after
 * the name.
 */
export const OWN_FONT =
  /^\/?assets\/instrument-(serif|sans)-latin-\d{3}-normal-[\w-]+\.woff2$/;
