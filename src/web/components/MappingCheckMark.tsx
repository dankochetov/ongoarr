import './MappingCheckMark.css'
import { Icon } from './Icon'

type MappingCheckMarkProps = {
  onOpen: () => void
}

export function MappingCheckMark({ onOpen }: MappingCheckMarkProps) {
  return (
    <button type="button" className="mapping-check-mark" onClick={onOpen}>
      <Icon name="alert" size="extraSmall" />
      Mapping needs a check
    </button>
  )
}
