import { getConfirmLabel } from '../mapper-files'
import type { ConfirmFacts } from '../mapper-files'
import { Button } from './Button'

type MapperConfirmButtonProps = ConfirmFacts & {
  /** True while the download request runs. */
  isBusy: boolean
  /** True while the preview loads again. The rows are about to change, so the button sends no request then. */
  isDisabled?: boolean
  onConfirm: () => void
}

export function MapperConfirmButton({ isBusy, isDisabled = false, onConfirm, ...facts }: MapperConfirmButtonProps) {
  return (
    <Button
      label={isBusy ? 'Starting' : getConfirmLabel(facts)}
      icon="download"
      variant="primary"
      // With this label nothing is selected and nothing is followed, so the request would do nothing.
      isDisabled={isDisabled || facts.labelKind === 'selectFiles'}
      isBusy={isBusy}
      onClick={onConfirm}
    />
  )
}
