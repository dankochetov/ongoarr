import './CommandField.css'
import type { Ref } from 'react'
import { Icon } from './Icon'
import { KeyHint } from './KeyHint'

type CommandFieldProps = {
  isApplePlatform: boolean
  ref?: Ref<HTMLButtonElement>
  onOpen: () => void
}

export function CommandField({ isApplePlatform, ref, onOpen }: CommandFieldProps) {
  return (
    <button ref={ref} type="button" className="command-field" aria-haspopup="dialog" onClick={onOpen}>
      <Icon name="search" />
      <span className="command-field-text">Paste a link, drop a .torrent, or search</span>
      <span className="command-field-short-text">Add or search</span>
      {isApplePlatform ? <KeyHint text="K" hasCommandSign /> : <KeyHint text="Ctrl K" />}
    </button>
  )
}
