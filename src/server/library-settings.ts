import { OwnerError } from './errors'

/** A root folder or a quality profile of a library. The name of a root folder is its path. */
export type LibraryOption = { id: number; name: string }

/**
 * Picks the option that the variable names by its name or by its id. An empty value picks the one option of a
 * library that has exactly one.
 */
export function pickLibraryOption(
  value: string,
  options: readonly LibraryOption[],
  libraryName: string,
  variableName: string,
): LibraryOption {
  const names = options.map((option) => option.name).join(', ')
  if (value === '') {
    if (options.length === 1) return options[0]!
    if (options.length === 0) {
      throw new OwnerError(`${variableName} is empty, and ${libraryName} has no value for it. Add one in ${libraryName}, then try again.`)
    }
    throw new OwnerError(
      `${variableName} is empty, and ${libraryName} has more than one value for it: ${names}. Choose one of these values for it in 'Settings'.`,
    )
  }
  const option = options.find((item) => item.name === value || String(item.id) === value)
  if (option !== undefined) return option
  throw new OwnerError(
    `${variableName} is "${value}", but ${libraryName} has no such value. Choose one of these values for it in 'Settings': ${names}.`,
  )
}
