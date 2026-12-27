/**
 * The colors of the dark theme in the form in which the browser reports them. They are the default values of
 * tokens.css. A story asserts a color only when the theme of the story is dark.
 */
export const DARK_COLORS = {
  background: 'rgb(11, 13, 16)',
  surface: 'rgb(19, 22, 27)',
  surfaceRaised: 'rgb(27, 31, 37)',
  text: 'rgb(236, 238, 241)',
  textMuted: 'rgb(155, 162, 172)',
  border: 'rgb(37, 42, 50)',
  borderStrong: 'rgb(58, 65, 75)',
  fieldBorder: 'rgb(101, 109, 121)',
  accent: 'rgb(198, 244, 50)',
  have: 'rgb(61, 220, 151)',
  missing: 'rgb(255, 116, 102)',
  missingTint: 'rgb(52, 23, 26)',
  downloading: 'rgb(108, 178, 255)',
  downloadingTint: 'rgb(20, 37, 59)',
  warning: 'rgb(255, 181, 71)',
  warningTint: 'rgb(46, 35, 18)',
  /** The good tone on the inverse surface of a toast. */
  onInverseGood: 'rgb(12, 127, 80)',
  /** The bad tone on the inverse surface of a toast. */
  onInverseBad: 'rgb(200, 50, 31)',
  /** The accent on the inverse surface of a toast, which is lighter than the accent of the page. */
  onInverseAccent: 'rgb(61, 105, 0)',
} as const
