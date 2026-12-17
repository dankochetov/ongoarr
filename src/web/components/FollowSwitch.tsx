import { useId } from 'react'
import { Switch } from './Switch'

type FollowSwitchProps = {
  isChecked: boolean
  isDisabled: boolean
  label: string
  /** The help text gives the reason when the topic cannot be followed. */
  help: string
  onChange: (isChecked: boolean) => void
}

export function FollowSwitch(props: FollowSwitchProps) {
  const switchId = useId()
  return <Switch id={switchId} {...props} />
}
