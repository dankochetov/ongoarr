import './ProblemList.css'
import { useEffect, useId, useRef } from 'react'
import { Button } from './Button'

type ProblemListProps = {
  /**
   * What stops the download. Each problem names the file that its button shows.
   * The list takes the focus each time it gets a new list of problems.
   */
  problems: readonly { path: string; text: string }[]
  /** Disables every button of the list. */
  isDisabled?: boolean
  /** Reports the path of the file of the problem whose button was pressed. */
  onShowFile: (path: string) => void
}

export function ProblemList({ problems, isDisabled, onShowFile }: ProblemListProps) {
  const titleId = useId()
  const listRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    listRef.current?.focus()
  }, [problems])

  if (problems.length === 0) return null
  const title = problems.length === 1 ? 'One problem stops' : `${problems.length} problems stop`
  return (
    <div ref={listRef} className="problem-list" role="group" aria-labelledby={titleId} tabIndex={-1}>
      <p className="problem-list-title" id={titleId}>
        {title} the download
      </p>
      <ul>
        {problems.map(({ path, text }) => (
          // One file can have two problems: a tick without a link, and a wrong code in its field.
          <li key={`${path} ${text}`}>
            <span>{text}</span>
            <Button
              label="Show the file"
              variant="link"
              size={32}
              isDisabled={isDisabled}
              onClick={() => onShowFile(path)}
            />
          </li>
        ))}
      </ul>
    </div>
  )
}
