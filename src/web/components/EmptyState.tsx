import './EmptyState.css'
import { Button } from './Button'

type EmptyStateProps = {
  title?: string
  text: string
  action?: { label: string; variant: 'default' | 'primary'; onClick: () => void }
  /** The small size is one line of muted text inside another part, such as a list without a match. */
  size?: 'default' | 'small'
}

export function EmptyState({ title, text, action, size = 'default' }: EmptyStateProps) {
  return (
    <div className="empty-state" data-size={size}>
      {title !== undefined && <h3>{title}</h3>}
      <p>{text}</p>
      {action !== undefined && <Button label={action.label} variant={action.variant} onClick={action.onClick} />}
    </div>
  )
}
