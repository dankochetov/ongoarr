import './MapperToolsBar.css'
import { Fragment } from 'react'
import type { ReactNode } from 'react'
import type { MapperAction } from '../mapper-actions'
import type { MapperFilter, MapperView } from '../mapper-files'
import { IconButton } from './IconButton'
import { SegmentedControl } from './SegmentedControl'
import type { SegmentedItem } from './SegmentedControl'

/** The filters in the order of the bar. */
const FILTER_LABELS: Record<MapperFilter, string> = {
  all: 'All',
  missing: 'Missing',
  notMapped: 'Not mapped',
  conflicts: 'Conflicts',
}

/** The key of each quick button is the kind of its action. */
const QUICK_BUTTONS = [
  { key: 'selectMissing', label: 'Select missing' },
  { key: 'selectAllLinked', label: 'Select all linked' },
  { key: 'selectNone', label: 'Select none' },
] as const

type QuickKind = (typeof QUICK_BUTTONS)[number]['key']

const VIEWS = [
  { key: 'lines', label: 'Lines' },
  { key: 'list', label: 'List' },
] as const

type MapperToolsBarProps = {
  filter: MapperFilter
  /** The count of each filter. The count of 'Conflicts' is a number of episodes. */
  counts: Record<MapperFilter, number>
  canUndo: boolean
  canRedo: boolean
  /** Disables every control of the bar. */
  isDisabled?: boolean
  /** Below 768 px the numbering is the first row of the bar, so it is also first in the Tab order there. */
  isNarrow: boolean
  numberingControl: ReactNode
  numberingLine: ReactNode
  isLoadingAgain: boolean
  /** The range control draws nothing while no video file is selected. */
  rangeControl: ReactNode
  /** The pressed button of the view switch. Without a view the bar has no view switch, like below 768 px. */
  view?: MapperView
  onAction: (action: MapperAction) => void
  onAskSonarrAgain: () => void
}

export function MapperToolsBar(props: MapperToolsBarProps) {
  const { filter, counts, canUndo, canRedo, isDisabled = false, numberingControl, numberingLine, onAction } = props
  const { view } = props
  const filters = (Object.keys(FILTER_LABELS) as MapperFilter[]).map((key): SegmentedItem => {
    const tone = key === 'conflicts' && counts[key] > 0 ? 'bad' : 'default'
    return { key, label: FILTER_LABELS[key], count: counts[key], tone }
  })
  const controlWithLine = (
    <Fragment key="numbering">
      {numberingControl}
      {numberingLine}
    </Fragment>
  )
  const fileControls = (
    <Fragment key="files">
      <SegmentedControl
        items={filters}
        selectedKey={filter}
        ariaLabel="Show files"
        isDisabled={isDisabled}
        onSelect={(key) => onAction({ kind: 'setFilter', filter: key as MapperFilter })}
      />
      <SegmentedControl
        items={QUICK_BUTTONS}
        ariaLabel="Select files to download"
        isDisabled={isDisabled}
        onSelect={(key) => onAction({ kind: key as QuickKind })}
      />
      {props.rangeControl}
    </Fragment>
  )
  return (
    <div className="mapper-tools-bar">
      {/* The keys let React move the two parts when the width crosses 768 px, so each control keeps its state. */}
      {props.isNarrow ? [controlWithLine, fileControls] : [fileControls, controlWithLine]}
      <div className="mapper-tools-bar-end">
        <IconButton
          icon="undo"
          ariaLabel="Undo"
          isDisabled={isDisabled || !canUndo}
          onClick={() => onAction({ kind: 'undo' })}
        />
        <IconButton
          icon="redo"
          ariaLabel="Redo"
          isDisabled={isDisabled || !canRedo}
          onClick={() => onAction({ kind: 'redo' })}
        />
        <IconButton
          icon="refresh"
          ariaLabel="Ask Sonarr again"
          isDisabled={isDisabled}
          isBusy={props.isLoadingAgain}
          onClick={props.onAskSonarrAgain}
        />
        {view !== undefined && (
          <SegmentedControl
            items={VIEWS}
            selectedKey={view}
            ariaLabel="View"
            isDisabled={isDisabled}
            onSelect={(key) => onAction({ kind: 'setView', view: key as MapperView })}
          />
        )}
      </div>
    </div>
  )
}
