import './ConnectionBanner.css'
import { Icon } from './Icon'

type ConnectionBannerProps = {
  /** The error text of the last state request, or nothing while the service answers. */
  message: string | null
}

export function ConnectionBanner({ message }: ConnectionBannerProps) {
  if (message === null) return null
  return (
    <div className="connection-banner" role="alert">
      <Icon name="alert" size="small" />
      <p>{message}</p>
    </div>
  )
}
