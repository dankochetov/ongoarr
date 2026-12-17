import './ExpandableMessage.css'
import { Button } from './Button'

const LONGEST_PLAIN_TEXT_LENGTH = 160

type ExpandableMessageProps = {
  text: string
  isExpanded: boolean
  isDisabled?: boolean
  onToggle: () => void
}

/** A text of more than 160 characters is cut to two lines, and a text button expands and collapses it. */
export function ExpandableMessage({ text, isExpanded, isDisabled, onToggle }: ExpandableMessageProps) {
  const isLong = text.length > LONGEST_PLAIN_TEXT_LENGTH
  return (
    <>
      <p className="expandable-message" data-cut={(isLong && !isExpanded) || undefined}>
        {text}
      </p>
      {isLong && (
        <Button
          variant="link"
          label={isExpanded ? 'Show less' : 'Show the full message'}
          isExpanded={isExpanded}
          isDisabled={isDisabled}
          onClick={onToggle}
        />
      )}
    </>
  )
}
