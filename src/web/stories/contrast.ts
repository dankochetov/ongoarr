/**
 * The color in the form in which the browser reports it, for example 'rgb(61, 220, 151)'. Only a fully opaque color is
 * accepted, because the contrast of a color with transparency depends on what lies behind it.
 */
function parseColor(color: string): [number, number, number] {
  const parts = color.match(/^rgba?\(([^)]*)\)$/)?.[1]?.trim().split(/[\s,/]+/)
  const isOpaque = parts?.length === 3 || (parts?.length === 4 && (Number(parts[3]) === 1 || parts[3] === '100%'))
  const numbers = parts?.slice(0, 3).map(Number)
  if (!isOpaque || numbers === undefined || numbers.some(Number.isNaN)) {
    throw new Error(`The color "${color}" is not fully opaque or not in the form rgb(red, green, blue). Use an opaque color.`)
  }
  return [numbers[0]!, numbers[1]!, numbers[2]!]
}

function getLuminance(color: string): number {
  const [red, green, blue] = parseColor(color).map((value) => {
    const part = value / 255
    return part <= 0.03928 ? part / 12.92 : ((part + 0.055) / 1.055) ** 2.4
  })
  return 0.2126 * red! + 0.7152 * green! + 0.0722 * blue!
}

/** The contrast ratio of two colors by the rule of WCAG 2, from 1 to 21. Both colors must be fully opaque. */
export function getContrastRatio(first: string, second: string): number {
  const [lighter, darker] = [getLuminance(first), getLuminance(second)].sort((a, b) => b - a)
  return (lighter! + 0.05) / (darker! + 0.05)
}
