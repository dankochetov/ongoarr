import './LoadFailure.css'
import { Button } from './Button'
import { Card } from './Card'
import { Icon } from './Icon'

type LoadFailureProps = {
  /** The error text of the first state request. */
  message: string
  isRetryBusy: boolean
  onRetry: () => void
}

export function LoadFailure({ message, isRetryBusy, onRetry }: LoadFailureProps) {
  return (
    <Card>
      <div className="load-failure">
        <Icon name="alert" size="large" />
        <p role="alert">{message}</p>
        <Button label="Try again" icon="refresh" isBusy={isRetryBusy} onClick={onRetry} />
      </div>
    </Card>
  )
}
