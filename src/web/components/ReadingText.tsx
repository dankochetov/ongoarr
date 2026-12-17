import './ReadingText.css'
import { Fragment } from 'react'
import { getReadingParts } from '../file-rows'
import { AbsoluteNumberTag } from './AbsoluteNumberTag'

type ReadingTextProps = {
  readNumbers: readonly number[]
  /** The absolute numbers of the linked episodes. */
  absoluteNumbers: readonly number[]
  /** A read number is printed with this number of digits at least. */
  digitCount: number
}

export function ReadingText({ readNumbers, absoluteNumbers, digitCount }: ReadingTextProps) {
  const { readText, absoluteEnds } = getReadingParts(readNumbers, absoluteNumbers, digitCount)
  if (readText === '' && absoluteEnds.length === 0) return null
  return (
    <span className="reading-text">
      {readText}
      {readText !== '' && absoluteEnds.length > 0 && ', '}
      {absoluteEnds.map((absoluteNumber, index) => (
        // Two episodes can carry the same absolute number, so the place in the list is the key.
        <Fragment key={index}>
          {index > 0 && '-'}
          <AbsoluteNumberTag absoluteNumber={absoluteNumber} />
        </Fragment>
      ))}
    </span>
  )
}
