import { expect, test } from 'bun:test'
import { OwnerError } from './errors'
import { pickLibraryOption } from './library-settings'

const ROOT_FOLDERS = [
  { id: 1, name: '/media/series' },
  { id: 2, name: '/media/anime' },
]

test('an empty value with two root folders gives an error that names SONARR_ROOT_FOLDER', () => {
  const pick = () => pickLibraryOption('', ROOT_FOLDERS, 'Sonarr', 'SONARR_ROOT_FOLDER')

  expect(pick).toThrow(
    new OwnerError(
      'SONARR_ROOT_FOLDER is empty, and Sonarr has more than one value for it: /media/series, /media/anime. ' +
        "Choose one of these values for it in 'Settings'.",
    ),
  )
})

test('an empty value with one root folder gives that folder', () => {
  expect(pickLibraryOption('', ROOT_FOLDERS.slice(0, 1), 'Sonarr', 'SONARR_ROOT_FOLDER')).toEqual(ROOT_FOLDERS[0]!)
})

test('a value picks the option with that name or that id', () => {
  expect(pickLibraryOption('/media/anime', ROOT_FOLDERS, 'Sonarr', 'SONARR_ROOT_FOLDER')).toEqual(ROOT_FOLDERS[1]!)
  expect(pickLibraryOption('1', ROOT_FOLDERS, 'Sonarr', 'SONARR_ROOT_FOLDER')).toEqual(ROOT_FOLDERS[0]!)
})

test('a value that the library does not have gives an error that names the variable and the values', () => {
  expect(() => pickLibraryOption('SD', [{ id: 4, name: 'HD-1080p' }], 'Sonarr', 'SONARR_QUALITY_PROFILE')).toThrow(
    'SONARR_QUALITY_PROFILE is "SD", but Sonarr has no such value. ' +
      "Choose one of these values for it in 'Settings': HD-1080p.",
  )
})

test('an empty value with no option asks the owner to add one in the library', () => {
  expect(() => pickLibraryOption('', [], 'Sonarr', 'SONARR_QUALITY_PROFILE')).toThrow(
    'SONARR_QUALITY_PROFILE is empty, and Sonarr has no value for it. Add one in Sonarr, then try again.',
  )
})
