import './MapperHead.css'
import { formatFileCount } from '../formats'
import { Button } from './Button'
import { FactList } from './FactList'
import type { Fact } from './FactList'
import { IconButton } from './IconButton'
import { Poster } from './Poster'
import { SmallLabel } from './SmallLabel'

const INFO_HASH_START_LENGTH = 10

type MapperHeadProps = {
  /** The id of the title element. The dialog takes its name from that element. */
  titleId: string
  title: string
  /** Names the kind of input, for example the name of the .torrent file. */
  smallLabel: string
  posterUrl?: string
  /** The head has preview data when it gets a release name. */
  releaseName?: string
  isNameInFull: boolean
  totalSizeText?: string
  fileCount?: number
  infoHash?: string
  topicLink?: string
  /** Disables every button of the head. */
  isDisabled?: boolean
  onToggleName: () => void
  onChangeSeries: () => void
  onClose: () => void
}

export function MapperHead(props: MapperHeadProps) {
  const { title, smallLabel, posterUrl, releaseName, isNameInFull } = props
  const { totalSizeText, fileCount, infoHash, topicLink, isDisabled = false } = props
  const facts: Fact[] = []
  if (totalSizeText !== undefined && fileCount !== undefined) {
    facts.push({ value: totalSizeText, caption: formatFileCount(fileCount) })
  }
  if (infoHash !== undefined) facts.push({ value: infoHash.slice(0, INFO_HASH_START_LENGTH), caption: 'Info hash' })
  if (topicLink !== undefined) facts.push({ value: 'Open the topic', caption: 'Topic', link: topicLink })

  return (
    <div className="mapper-head">
      {posterUrl !== undefined && <Poster url={posterUrl} alt="" size="head" />}
      <div className="mapper-head-titles">
        <SmallLabel text={smallLabel} tone="accent" />
        <h2 id={props.titleId}>{title}</h2>
        {releaseName !== undefined && (
          <button
            type="button"
            className="mapper-release-name"
            aria-expanded={isNameInFull}
            title={releaseName}
            disabled={isDisabled}
            onClick={props.onToggleName}
          >
            {releaseName}
          </button>
        )}
      </div>
      {facts.length > 0 && (
        <div className="mapper-head-facts">
          <FactList items={facts} />
        </div>
      )}
      {releaseName !== undefined && (
        <Button label="Change series" variant="quiet" isDisabled={isDisabled} onClick={props.onChangeSeries} />
      )}
      <IconButton icon="close" ariaLabel="Close" isDisabled={isDisabled} onClick={props.onClose} />
    </div>
  )
}
