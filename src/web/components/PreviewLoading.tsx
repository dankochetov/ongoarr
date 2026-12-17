import './PreviewLoading.css'
import { MAGNET_NOTE } from '../palette'
import { PlaceholderBlock } from './PlaceholderBlock'

type PreviewLoadingProps = {
  /** The preview goes through a magnet link, so qBittorrent must fetch the file list first. */
  isMagnet: boolean
}

export function PreviewLoading({ isMagnet }: PreviewLoadingProps) {
  return (
    <div className="preview-loading">
      {/* The text stands outside the busy region, because assistive technology can wait with a busy region. */}
      <p role="status">
        {isMagnet
          ? `qBittorrent is fetching the file list. ${MAGNET_NOTE}`
          : 'Reading the file list and asking Sonarr to map every file to an episode.'}
      </p>
      <section className="preview-loading-columns" aria-label="Preview" aria-busy="true">
        <PlaceholderBlock height={48} count={7} />
        <div />
        <PlaceholderBlock height={40} count={7} />
      </section>
    </div>
  )
}
