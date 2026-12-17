import './MapperFooter.css'
import type { ReactNode } from 'react'
import { FactList } from './FactList'
import type { Fact } from './FactList'
import { Icon } from './Icon'

type MapperFooterProps =
  | { step: 'seriesPicker' | 'loading' }
  | {
      step: 'mapping'
      selectedFileCount: number
      /** The size that the service downloads for the selected files. */
      sizeText: string
      /** The number of episodes with a conflict. */
      conflictCount: number
      /** The mapper of an existing source has no follow switch. */
      followSwitch?: ReactNode
      confirmButton: ReactNode
      /** The error text of the download request that failed last. */
      requestError?: string
    }

export function MapperFooter(props: MapperFooterProps) {
  if (props.step !== 'mapping') {
    return (
      <div className="mapper-footer">
        {props.step === 'seriesPicker' && (
          <p>Nothing reaches qBittorrent before you confirm the files and start the download.</p>
        )}
      </div>
    )
  }

  const { selectedFileCount, conflictCount, requestError } = props
  const facts: Fact[] = [
    { value: String(selectedFileCount), caption: selectedFileCount === 1 ? 'file' : 'files' },
    { value: props.sizeText, caption: 'with subtitles and fonts' },
  ]
  if (conflictCount > 0) {
    facts.push({ value: String(conflictCount), caption: conflictCount === 1 ? 'conflict' : 'conflicts', tone: 'bad' })
  }
  return (
    <div className="mapper-footer">
      {requestError !== undefined && (
        <p className="mapper-footer-error" role="alert">
          <Icon name="alert" size="small" />
          <span>{requestError}</span>
        </p>
      )}
      <div className="mapper-footer-row">
        {props.followSwitch !== undefined && <div className="mapper-footer-follow">{props.followSwitch}</div>}
        <FactList items={facts} size="md" />
        {props.confirmButton}
      </div>
    </div>
  )
}
