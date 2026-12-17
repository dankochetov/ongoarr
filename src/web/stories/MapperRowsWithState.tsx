import { useRef, useState } from 'react'
import { MapperRows } from '../components/MapperRows'
import { MapperToolsBar } from '../components/MapperToolsBar'
import { RangeControl } from '../components/RangeControl'
import type { ToastContent } from '../components/Toast'
import { ToastStack } from '../components/ToastStack'
import type { ToastData } from '../components/ToastStack'
import { useLinkDrag } from '../components/use-link-drag'
import { applyMapperAction } from '../mapper-actions'
import type { MapperAction } from '../mapper-actions'
import { getMapperCounts } from '../mapper-files'
import type { MapperView } from '../mapper-files'
import type { MapperState } from '../mapper-state'
import { useMapperToasts } from '../use-mapper-toasts'

type MapperRowsWithStateProps = {
  /** A mapper that shows the rows of a preview. */
  state: MapperState
  /** Without the tools bar the rows stand alone, and the place around them gives them their size. */
  hasTools?: boolean
  /** With toasts each message of the last action shows as a toast, like on the page. */
  hasToasts?: boolean
  /** The lines view shows the file tree with the episodes column and the link lines. */
  view?: MapperView
  onAction: (action: MapperAction) => void
  onOpenPicker: (path: string) => void
}

/**
 * The tools bar and the rows of a mapper, without the dialog around them. It holds the mapper state and
 * applies each action to it, like the root component of the page does.
 */
export function MapperRowsWithState(props: MapperRowsWithStateProps) {
  const { state: stateAtStart, hasTools = true, hasToasts = false, onAction, onOpenPicker } = props
  const { view = 'list' } = props
  const [state, setState] = useState(stateAtStart)
  const [toasts, setToasts] = useState<ToastData[]>([])
  const lastToastId = useRef(0)
  const applyAction = (action: MapperAction) => {
    onAction(action)
    setState((current) => applyMapperAction(current, action))
  }
  const addToast = (toast: ToastContent) => {
    lastToastId.current += 1
    const id = lastToastId.current
    setToasts((list) => [...list, { ...toast, id }])
  }
  useMapperToasts(hasToasts ? state : null, addToast, (_, action) => applyAction(action))
  const { step } = state
  const { drag, startDrag } = useLinkDrag(step.kind === 'loaded' ? step : null, applyAction)
  if (step.kind !== 'loaded') return null
  const { mapping } = step
  const rows = (
    <MapperRows
      mapped={step}
      view={view}
      seriesTitle="Moonlit Harbor"
      drag={drag}
      onAction={applyAction}
      onOpenPicker={onOpenPicker}
      onDragStart={startDrag}
    />
  )
  const toastStack = hasToasts && (
    <ToastStack toasts={toasts} onDismiss={(id) => setToasts((list) => list.filter((toast) => toast.id !== id))} />
  )
  if (!hasTools) {
    return (
      <>
        {rows}
        {toastStack}
      </>
    )
  }
  return (
    <div style={{ display: 'grid', gridTemplateRows: 'auto minmax(0, 1fr)', height: 640 }}>
      <MapperToolsBar
        filter={mapping.filter}
        counts={getMapperCounts(step)}
        canUndo={mapping.undoSteps.length > 0}
        canRedo={mapping.redoSteps.length > 0}
        isNarrow={false}
        numberingControl={null}
        numberingLine={null}
        isLoadingAgain={false}
        rangeControl={<RangeControl mapped={step} onAction={applyAction} />}
        onAction={applyAction}
        onAskSonarrAgain={() => {}}
      />
      {rows}
      {toastStack}
    </div>
  )
}

/**
 * The parts of a story that shows the lines view of a mapper in a box of 600 px height. Each list shows 512 px.
 * For the fixture with the season folders that is the place of the six first files of the folder 'Season 1' in
 * the file list, and of the whole season 1 in the episodes column. The story fills the window, and the mark
 * 'isWholeTree' tells the decorator of a story file to put no box of its own around the view.
 */
export function createLinesStory(state: MapperState, onAction: (action: MapperAction) => void, hasToasts = false) {
  return {
    render: () => (
      <div style={{ height: 600 }}>
        <MapperRowsWithState
          state={state}
          view="lines"
          hasTools={false}
          hasToasts={hasToasts}
          onAction={onAction}
          onOpenPicker={() => {}}
        />
      </div>
    ),
    parameters: { isWholeTree: true, layout: 'fullscreen' },
  }
}
