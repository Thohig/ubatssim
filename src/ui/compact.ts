/**
 * The compact layout for phones: a status bar instead of the instrument
 * panel, one log line, and held sideways one view button and a telegraph lever (style.css).
 * The same media query is used in CSS and, for behaviour, here.
 */
export const COMPACT_QUERY = '(max-width: 840px), (max-height: 500px)';

/** True when the compact (phone) layout is in use. */
export function isCompact(): boolean {
  try {
    return typeof window.matchMedia === 'function' && window.matchMedia(COMPACT_QUERY).matches;
  } catch {
    return false;
  }
}

/**
 * The compact layout on an upright screen (taller than wide): a tab bar, three chips for depth, course and speed,
 * and one control at a time in a sheet over them (style.css has the same query).
 */
export const PORTRAIT_QUERY = '(max-width: 840px) and (orientation: portrait)';

/** True when the compact layout's upright form is in use. */
export function isPortrait(): boolean {
  try {
    return typeof window.matchMedia === 'function' && window.matchMedia(PORTRAIT_QUERY).matches;
  } catch {
    return false;
  }
}
