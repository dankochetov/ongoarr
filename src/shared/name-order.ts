const DIGIT = /^\d/

function readDigits(text: string, start: number): string {
  let end = start
  while (end < text.length && DIGIT.test(text[end]!)) end += 1
  return text.slice(start, end)
}

function compareDigits(first: string, second: string): number {
  // The runs can be longer than a safe integer, so they are compared as texts without their leading zeros.
  const firstDigits = first.replace(/^0+/, '')
  const secondDigits = second.replace(/^0+/, '')
  if (firstDigits.length !== secondDigits.length) return firstDigits.length - secondDigits.length
  return firstDigits < secondDigits ? -1 : firstDigits > secondDigits ? 1 : 0
}

/** Name order: lower case, code units and no locale. A run of digits against a run of digits counts as a number. */
export function compareInNameOrder(firstPath: string, secondPath: string): number {
  const first = firstPath.toLowerCase()
  const second = secondPath.toLowerCase()
  let firstIndex = 0
  let secondIndex = 0
  while (firstIndex < first.length && secondIndex < second.length) {
    if (DIGIT.test(first[firstIndex]!) && DIGIT.test(second[secondIndex]!)) {
      const firstDigits = readDigits(first, firstIndex)
      const secondDigits = readDigits(second, secondIndex)
      const order = compareDigits(firstDigits, secondDigits)
      if (order !== 0) return order
      firstIndex += firstDigits.length
      secondIndex += secondDigits.length
    } else {
      const order = first.charCodeAt(firstIndex) - second.charCodeAt(secondIndex)
      if (order !== 0) return order
      firstIndex += 1
      secondIndex += 1
    }
  }
  return first.length - firstIndex - (second.length - secondIndex)
}
