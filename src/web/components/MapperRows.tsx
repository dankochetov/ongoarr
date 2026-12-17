import type { RefObject } from 'react'
import { getColumnSeasons } from '../episode-rows'
import type { DragSource } from '../link-drag'
import { getLinkLines } from '../link-lines'
import type { MapperAction } from '../mapper-actions'
import type { MappedPreview, MapperView } from '../mapper-files'
import { EpisodesColumn } from './EpisodesColumn'
import { FileTree } from './FileTree'
import { MapperLinesView } from './MapperLinesView'
import { MapperListView } from './MapperListView'
import type { DragView } from './use-link-drag'

type MapperRowsProps = {
  /** The preview with the links, the ticks and the folders that the file tree shows expanded. */
  mapped: MappedPreview & { expandedFolderIds: ReadonlySet<string> }
  view: MapperView
  seriesTitle: string
  /** True while the preview loads again. The rows of the preview before stay visible for that time. */
  isLoading?: boolean
  /** Disables every control of the rows. */
  isDisabled?: boolean
  drag: DragView | null
  /** Gets the list of the file rows. It scrolls by itself from 768 px of width. Below that, the mapper scrolls it. */
  fileListRef?: RefObject<HTMLUListElement | null>
  /** The file of the last press on 'Show the file'. The file tree scrolls to it and focuses its code field. */
  fileToFocus?: { path: string }
  onAction: (action: MapperAction) => void
  onOpenPicker: (path: string) => void
  onDragStart: (source: DragSource, move: PointerEvent) => void
}

/** The rows of a mapper: the file tree, and in the lines view also the episodes column and the link lines. */
export function MapperRows(props: MapperRowsProps) {
  const { mapped, view, isLoading, isDisabled, drag, onAction, onDragStart } = props
  const { mapping } = mapped
  const fileTree = (
    <FileTree
      mapped={mapped}
      expandedFolderIds={mapped.expandedFolderIds}
      isDisabled={isDisabled}
      view={view}
      listRef={props.fileListRef}
      fileToFocus={props.fileToFocus}
      onAction={onAction}
      onOpenPicker={props.onOpenPicker}
      onDragStart={onDragStart}
    />
  )
  if (view === 'list') return <MapperListView isLoading={isLoading} fileTree={fileTree} />
  return (
    <MapperLinesView
      isLoading={isLoading}
      isDisabled={isDisabled}
      fileTree={fileTree}
      episodesColumn={
        <EpisodesColumn
          seriesTitle={props.seriesTitle}
          seasons={getColumnSeasons(mapped)}
          collapsedSeasons={mapping.collapsedSeasons}
          highlightedCode={mapping.highlightedCode}
          armedPort={mapping.armedPort}
          dropTarget={drag?.target}
          isDisabled={isDisabled}
          onAction={onAction}
        />
      }
      lines={getLinkLines(mapped, mapped.expandedFolderIds)}
      highlightedCode={mapping.highlightedCode}
      armedPort={mapping.armedPort}
      portPathToFocus={mapping.portPathToFocus}
      drag={drag}
      onDragStart={onDragStart}
    />
  )
}
