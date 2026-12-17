import './tree-rows.css'
import './FolderRow.css'
import type { CSSProperties } from 'react'
import { formatVideoCount } from '../formats'
import { LINE_PORT_ATTRIBUTES, getLineRowAttributes } from '../link-lines'
import type { MapperAction } from '../mapper-actions'
import type { FolderCheck, MapperView } from '../mapper-files'
import { Checkbox } from './Checkbox'
import { Icon } from './Icon'
import { LinkPort } from './LinkPort'

type FolderRowProps = {
  folder: { id: string; name: string }
  depth: number
  /** The number of video files directly in the folder and below it. */
  videoCount: number
  /** The size of these video files. */
  sizeText: string
  /** The number of these video files that are selected. */
  selectedCount: number
  /** The check box stands for the video files below the folder that the filter shows. Without one it is disabled. */
  check: FolderCheck
  /** True when a video file lies directly in the folder. Only such a folder has a port in the lines view. */
  hasPort?: boolean
  /** True after a press on the port of the row, until the row is disarmed. */
  isArmed?: boolean
  view?: MapperView
  isExpanded: boolean
  isDisabled?: boolean
  /** The tab index of every control of the row. The arrow keys of the file tree move between the rows. */
  tabIndex?: 0 | -1
  onToggle: () => void
  onAction: (action: MapperAction) => void
  /** Reports the move of the pointer that starts a drag from the port of the row. */
  onDragStart?: (move: PointerEvent) => void
}

export function FolderRow(props: FolderRowProps) {
  const { folder, depth, videoCount, sizeText, selectedCount, check, isExpanded, onToggle, onAction } = props
  const { onDragStart } = props
  const { hasPort = false, isArmed = false, view = 'list', isDisabled = false, tabIndex } = props
  return (
    <li
      className="tree-row folder-row"
      aria-level={depth + 1}
      data-armed={isArmed || undefined}
      {...getLineRowAttributes({ kind: 'folder', id: folder.id })}
      style={{ '--depth': depth } as CSSProperties}
    >
      <button
        type="button"
        className="folder-row-toggle"
        aria-expanded={isExpanded}
        aria-label={`${isExpanded ? 'Collapse' : 'Expand'} ${folder.name}`}
        disabled={isDisabled}
        tabIndex={tabIndex}
        onClick={onToggle}
      >
        <Icon name="chevron" size="small" />
      </button>
      <Checkbox
        isChecked={check === 'checked'}
        isMixed={check === 'mixed'}
        isDisabled={isDisabled || check === 'disabled'}
        tabIndex={tabIndex}
        ariaLabel={`Select the videos in ${folder.name}`}
        onChange={() => onAction({ kind: 'toggleFolderFiles', folderId: folder.id })}
      />
      <div className="tree-row-main">
        <span className="folder-row-name">{folder.name}</span>
        <span className="tree-row-meta">
          <span>{formatVideoCount(videoCount)}</span>
          <span className="tree-row-size">{sizeText}</span>
          {selectedCount > 0 && <span>{selectedCount} selected</span>}
        </span>
      </div>
      {view === 'lines' && hasPort && (
        <LinkPort
          variant="folder"
          isArmed={isArmed}
          ariaLabel={`Map the videos in ${folder.name}`}
          isDisabled={isDisabled}
          tabIndex={tabIndex}
          onArm={() => onAction({ kind: 'togglePort', port: { kind: 'folder', id: folder.id } })}
          onDragStart={onDragStart}
        />
      )}
      {/* The lines of the files in a collapsed folder start at the place of the port, also without a port. */}
      {view === 'lines' && !hasPort && <span {...LINE_PORT_ATTRIBUTES} />}
    </li>
  )
}
