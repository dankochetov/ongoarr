import './Tag.css'
import type { EpisodeStatus } from '../api'
import { Icon } from './Icon'
import type { IconName } from './icons'
import './status-looks.css'
import { STATUS_LABELS } from '../status-labels'

type TagProps = {
  text: string
  kind: 'site' | 'linkKind' | 'best' | 'code' | 'note'
  /** The tone of a note. */
  tone?: 'default' | 'bad' | 'get'
  /** The status look of a code. */
  status?: EpisodeStatus
  /** The place of a source in the order of priority and then rank, for a site tag of a series with several sources. */
  rank?: number
  /** With an icon the text is hidden from view and stays available to assistive technology. */
  icon?: IconName
}

export function Tag({ text, kind, tone = 'default', status, rank, icon }: TagProps) {
  const hasStatus = kind === 'code' && status !== undefined
  return (
    <span
      className={hasStatus ? 'tag status-look' : 'tag'}
      data-kind={kind}
      data-tone={kind === 'note' ? tone : undefined}
      data-status={hasStatus ? status : undefined}
      role={icon === undefined ? undefined : 'img'}
      aria-label={icon === undefined ? undefined : text}
    >
      {icon !== undefined && <Icon name={icon} size="extraSmall" />}
      <span className={icon === undefined ? undefined : 'visually-hidden'}>
        {text}
        {rank !== undefined && ` #${rank}`}
      </span>
      {hasStatus && <span className="visually-hidden">, {STATUS_LABELS[status]}</span>}
    </span>
  )
}
