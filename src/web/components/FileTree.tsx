import './FileTree.css'
import { useEffect, useId, useRef, useState } from 'react'
import type { RefObject } from 'react'
import { buildFileTree, filterFileTree, getTreeRows } from '../file-tree'
import type { TreeRow } from '../file-tree'
import { formatSize } from '../formats'
import type { DragSource } from '../link-drag'
import { getLineListAttributes } from '../link-lines'
import type { MapperAction } from '../mapper-actions'
import { getChangedPaths, getFolderCheck, getMapperFiles, getShownPaths } from '../mapper-files'
import type { MappedPreview, MapperView } from '../mapper-files'
import { isTextField } from '../shortcuts'
import { STATUS_LABELS } from '../status-labels'
import { EmptyState } from './EmptyState'
import { EpisodeCodeOptions } from './EpisodeCodeInput'
import { FileRow } from './FileRow'
import { FolderRow } from './FolderRow'
import { getGridMove, useArrowKeyFocus } from './use-arrow-key-focus'
import type { FocusMove } from './use-arrow-key-focus'

type FileTreeProps = {
  /** The preview with the links, the ticks and the filter of the moment. The tree shows the rows of that filter. */
  mapped: MappedPreview
  expandedFolderIds: ReadonlySet<string>
  /** Disables every control of the rows. */
  isDisabled?: boolean
  /** Only the rows of the lines view have ports. */
  view?: MapperView
  /** Gets the list of the rows. The list scrolls by itself from 768 px of width. Below that, the mapper scrolls it. */
  listRef?: RefObject<HTMLUListElement | null>
  /**
   * The file of the last press on 'Show the file'. Each press gives a new value, also for the same file.
   * The tree then scrolls to the row of the file and puts the focus on its code field.
   */
  fileToFocus?: { path: string }
  onAction: (action: MapperAction) => void
  /** Reports the path of the file whose button for the episode picker was pressed. */
  onOpenPicker: (path: string) => void
  /** Reports the move of the pointer that starts a drag from the port of a row, with what the row holds. */
  onDragStart?: (source: DragSource, move: PointerEvent) => void
}

/** The controls of the rows that can take the focus. */
const ENABLED_CONTROLS = 'button:enabled, input:enabled'

const GRID_MOVE = getGridMove((control) => ({
  left: control.getBoundingClientRect().left,
  // Each control gets the top edge of its row, so the controls of one row count as one row of cells.
  top: control.closest('li')!.getBoundingClientRect().top,
}))

const ROW_MOVE: FocusMove = (controls, index, key) => {
  // In a code field the arrow keys open the list of suggestions and move in it.
  if ((key !== 'ArrowUp' && key !== 'ArrowDown') || isTextField(controls[index]!)) return undefined
  return GRID_MOVE(controls, index, key)
}

function getRowKey(row: TreeRow): string {
  // No path of a file ends with a slash, so the key of a folder differs from every key of a file.
  return row.kind === 'folder' ? `${row.folder.id}/` : row.file.path
}

export function FileTree(props: FileTreeProps) {
  const { mapped, expandedFolderIds, isDisabled, view = 'list', fileToFocus } = props
  const { onAction, onOpenPicker, onDragStart } = props
  const headId = useId()
  const codeOptionsId = useId()
  // Every action gives the mapper a new mapping, so the pair holds the mapping before and after the last action.
  const [lastChange, setLastChange] = useState({ before: mapped.mapping, after: mapped.mapping })
  if (lastChange.after !== mapped.mapping) setLastChange({ before: lastChange.after, after: mapped.mapping })
  const changedPaths = getChangedPaths(lastChange.before, lastChange.after)
  const { armedPort } = mapped.mapping
  const { episodes } = mapped.preview
  const root = buildFileTree({ files: getMapperFiles(mapped), episodes })
  const rows = getTreeRows(filterFileTree(root, getShownPaths(mapped)), expandedFolderIds)
  const treeRowsRef = useRef<HTMLUListElement>(null)
  const listRef = props.listRef ?? treeRowsRef
  const rowKeys = rows.map(getRowKey)
  // Only the controls of one row are stops of the Tab key, so the number of stops does not grow with the number
  // of rows. A row without a control is no stop. A busy tree keeps its stop, because a browser takes the focus from
  // a disabled control whose tab index changes.
  const stopKeys = rows.flatMap((row) => (row.kind === 'folder' || row.file.video !== null ? [getRowKey(row)] : []))
  const { getTabIndex, groupProps } = useArrowKeyFocus(stopKeys, ROW_MOVE, {
    controlSelector: ENABLED_CONTROLS,
    getStopId: (control) => rowKeys[[...(listRef.current?.children ?? [])].indexOf(control.closest('li')!)],
  })

  const handledFile = useRef(fileToFocus)
  useEffect(() => {
    // A tree that is drawn anew, for example after 'Change series', does not show the file again.
    if (fileToFocus === undefined || fileToFocus === handledFile.current) return
    handledFile.current = fileToFocus
    const index = rows.findIndex((row) => row.kind === 'file' && row.file.path === fileToFocus.path)
    const rowElement = listRef.current?.children[index]
    rowElement?.scrollIntoView({ block: 'center' })
    const codeField = rowElement?.querySelector<HTMLElement>('.episode-code-input')
    // In a low window the row can be higher than the visible part of the list, which then cuts the field off.
    codeField?.scrollIntoView({ block: 'nearest' })
    codeField?.focus({ preventScroll: true })
  }, [fileToFocus])

  return (
    <section className="file-tree" aria-labelledby={headId}>
      <h3 className="file-tree-head" id={headId}>
        Torrent
      </h3>
      <EpisodeCodeOptions
        id={codeOptionsId}
        options={episodes.map(({ code, status }) => ({ code, statusLabel: STATUS_LABELS[status] }))}
      />
      {rows.length === 0 && <EmptyState size="small" text="No file matches this filter." />}
      {rows.length > 0 && (
        <ul
          ref={listRef}
          className="file-tree-rows"
          {...getLineListAttributes('files')}
          {...groupProps}
        >
          {rows.map((row) =>
            row.kind === 'folder' ? (
              <FolderRow
                key={getRowKey(row)}
                folder={row.folder}
                depth={row.depth}
                videoCount={row.folder.videoCount}
                sizeText={formatSize(row.folder.videoSize)}
                selectedCount={row.folder.selectedCount}
                check={getFolderCheck(mapped, row.folder.id)}
                hasPort={row.folder.hasDirectVideo}
                isArmed={armedPort?.kind === 'folder' && armedPort.id === row.folder.id}
                view={view}
                isExpanded={expandedFolderIds.has(row.folder.id)}
                isDisabled={isDisabled}
                tabIndex={getTabIndex(getRowKey(row))}
                onToggle={() => onAction({ kind: 'toggleFolder', folderId: row.folder.id })}
                onAction={onAction}
                onDragStart={onDragStart && ((move) => onDragStart({ kind: 'folder', folderId: row.folder.id }, move))}
              />
            ) : (
              <FileRow
                key={getRowKey(row)}
                file={row.file}
                depth={row.depth}
                wrongCode={mapped.mapping.wrongCodes.get(row.file.path)}
                isChanged={changedPaths.has(row.file.path)}
                isArmed={armedPort?.kind === 'file' && armedPort.id === row.file.path}
                isDisabled={isDisabled}
                tabIndex={getTabIndex(getRowKey(row))}
                codeOptionsId={codeOptionsId}
                view={view}
                onAction={onAction}
                onOpenPicker={() => onOpenPicker(row.file.path)}
                onDragStart={onDragStart && ((move) => onDragStart({ kind: 'file', path: row.file.path }, move))}
              />
            ),
          )}
        </ul>
      )}
    </section>
  )
}
