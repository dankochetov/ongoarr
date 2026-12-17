import './DropOverlay.css'
import { Icon } from './Icon'
import { TopLayerPortal } from './TopLayerPortal'

type DropOverlayProps = {
  isVisible: boolean
}

export function DropOverlay({ isVisible }: DropOverlayProps) {
  if (!isVisible) return null
  return (
    <TopLayerPortal>
      <div className="drop-overlay">
        <div className="drop-overlay-box">
          <Icon name="download" size="large" />
          <p className="drop-overlay-title">Drop to preview</p>
          <p>Ongoarr reads the file list. Nothing reaches qBittorrent before you start the download.</p>
        </div>
      </div>
    </TopLayerPortal>
  )
}
