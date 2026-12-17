import './DownloadBar.css'
import { formatCodeList } from '../formats'
import { ProgressBar } from './ProgressBar'

type DownloadBarProps = {
  /** The episode codes of the job, sorted by episode. */
  codes: readonly string[]
  /** The progress that qBittorrent reports, from 0 to 1, or null when it reports none. */
  fraction: number | null
}

export function DownloadBar({ codes, fraction }: DownloadBarProps) {
  const codeList = formatCodeList(codes)
  return (
    <div className="download-bar">
      <p className="download-bar-head">
        <b>Downloading {codeList}</b>
        <span className="download-bar-progress">
          {fraction === null ? 'Waiting for qBittorrent' : `${Math.round(fraction * 100)}%`}
        </span>
      </p>
      <ProgressBar fraction={fraction} ariaLabel={`Download of ${codeList}`} />
    </div>
  )
}
