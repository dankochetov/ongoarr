import './MapperDialog.css'
import { useEffect, useRef } from 'react'
import type { ReactNode, UIEvent } from 'react'
import { getHistoryShortcut, isTextField } from '../shortcuts'
import { NARROW_LOW_QUERY, NARROW_QUERY } from '../use-is-narrow'
import { Dialog } from './Dialog'
import { FIRST_CONTROL_SELECTOR, isInTopDialog } from './TopLayerPortal'
import { useFocusFallback } from './use-focus-fallback'

/** The boxes that scroll the rows: the list from 768 px, the content area below that, and the scroll area when low. */
const SCROLL_BOXES = '.mapper-scroll, .mapper-content, .file-tree-rows'
const ROWS = '.file-tree-rows > li'

type MapperDialogProps = {
  isOpen: boolean
  /** The id of the title in the head. The title names the dialog. */
  titleId: string
  /** True while the mapper shows the rows of a preview. */
  hasRows: boolean
  /** True while the download request runs. The mapper does not close in that time. */
  isBusy?: boolean
  head: ReactNode
  /** Without tools the mapper draws no tools bar. */
  tools?: ReactNode
  /** A banner that stands under the tools bar and above the rows. */
  banner?: ReactNode
  body: ReactNode
  /** The list of what stops the download. It stands above the footer. */
  problemList?: ReactNode
  footer: ReactNode
  /**
   * Reports that the owner or the browser asks to close the mapper. With isClosedByBrowser the browser has
   * closed the dialog by itself, so nothing can keep the mapper open.
   */
  onRequestClose: (isClosedByBrowser: boolean) => void
  /** Reports that the exit animation ended and that the mapper is closed. */
  onExitEnd?: () => void
  /** Reports Ctrl or Cmd with Z, with and without Shift, from every place in the mapper except a text field. */
  onHistoryShortcut: (kind: 'undo' | 'redo') => void
  /**
   * Given only while a port is armed. The Escape key then reports this callback from every place in the mapper,
   * and it does nothing else.
   */
  onDisarmPort?: () => void
  /**
   * Given only while a drag runs. The Escape key reports this callback from every place in the mapper before
   * it disarms a port, and it does nothing else.
   */
  onCancelDrag?: () => void
}

export function MapperDialog(props: MapperDialogProps) {
  const { isOpen, titleId, hasRows, isBusy = false, head, tools, banner, body, problemList, footer } = props
  const { onRequestClose, onHistoryShortcut, onDisarmPort, onCancelDrag } = props
  // The first of these that applies owns the Escape key, and the mapper stays open.
  const onEscape = onCancelDrag ?? onDisarmPort
  const shellRef = useRef<HTMLDivElement>(null)
  const getFirstControl = () => shellRef.current?.querySelector<HTMLElement>(FIRST_CONTROL_SELECTOR) ?? null
  // A step of the mapper can remove or disable the control that has the focus. The focus then goes to the check box
  // of the first row that the step changed, or to the first control when the list shows no such row.
  const focusHandlers = useFocusFallback(() => {
    // In a busy mapper the check boxes are disabled and cannot take the focus.
    const changedRowCheckbox = shellRef.current?.querySelector<HTMLElement>(
      '[data-changed] input[type="checkbox"]:enabled',
    )
    // The focus arrives without a scroll, and the row can stand outside the visible part of the list.
    changedRowCheckbox?.scrollIntoView({ block: 'nearest' })
    return changedRowCheckbox ?? getFirstControl()
  })

  // The row at the top of the box that scrolls. A change of the window gives the rows another box to scroll in, and
  // this row moves with them.
  const topRowIndex = useRef(0)
  function rememberTopRow(event: UIEvent<HTMLElement>) {
    const box = event.target as HTMLElement
    // A box that the window has just changed can still send its last scroll event. It does not scroll the rows now.
    const { display, overflowY } = getComputedStyle(box)
    if (!box.matches(SCROLL_BOXES) || display === 'contents' || overflowY !== 'auto') return
    const rows = [...shellRef.current!.querySelectorAll(ROWS)]
    const index = rows.findIndex((row) => row.getBoundingClientRect().bottom > box.getBoundingClientRect().top)
    topRowIndex.current = index === -1 ? rows.length - 1 : index
  }

  useEffect(() => {
    // Both queries are those of the style sheet that picks the box. They change only when the box changes.
    const queries = [NARROW_QUERY, NARROW_LOW_QUERY].map((query) => matchMedia(query))
    function keepThePlace() {
      const shell = shellRef.current!
      // The first row starts at the top of a new box already, and below the tools bar of a narrow window.
      if (topRowIndex.current > 0) shell.querySelectorAll(ROWS)[topRowIndex.current]?.scrollIntoView({ block: 'start' })
      const focused = document.activeElement
      if (focused instanceof HTMLElement && shell.contains(focused)) focused.scrollIntoView({ block: 'nearest' })
    }
    for (const query of queries) query.addEventListener('change', keepThePlace)
    return () => {
      for (const query of queries) query.removeEventListener('change', keepThePlace)
    }
  }, [])

  // The rows appear only after the preview of a new torrent or of a new series, and the focus rule names that moment.
  useEffect(() => {
    topRowIndex.current = 0
    if (isOpen && hasRows) getFirstControl()?.focus()
  }, [isOpen, hasRows])

  // The listener lives as long as the mapper, so it reads the newest callback through this box.
  const historyCallback = useRef(onHistoryShortcut)
  useEffect(() => {
    historyCallback.current = onHistoryShortcut
  })

  // A click on a text of the mapper moves the focus to the dialog element, and a toast stands beside the shell.
  // No key press at these places passes the shell, so the document gets the listener.
  useEffect(() => {
    function reportShortcut(event: KeyboardEvent) {
      const shortcut = getHistoryShortcut(event)
      if (shortcut === null || !isInTopDialog(shellRef.current!)) return
      // In a text field these keys undo and redo the typed text.
      if (isTextField(event.target as Element)) return
      event.preventDefault()
      historyCallback.current(shortcut)
    }
    document.addEventListener('keydown', reportShortcut)
    return () => document.removeEventListener('keydown', reportShortcut)
  }, [])

  // A running drag and an armed port own the Escape key in the mapper, in that order. The listener gets the key on
  // its way down to the control with the focus, so a changed code field keeps its text and the mapper stays open.
  useEffect(() => {
    if (onEscape === undefined) return
    const runOnEscape = (event: KeyboardEvent) => {
      // A dialog above the mapper, like the question of the mapper, is on top and gets the key.
      if (event.key !== 'Escape' || !isInTopDialog(shellRef.current!)) return
      event.preventDefault()
      event.stopPropagation()
      onEscape()
    }
    document.addEventListener('keydown', runOnEscape, true)
    return () => document.removeEventListener('keydown', runOnEscape, true)
  }, [onEscape])

  return (
    <Dialog
      isOpen={isOpen}
      ariaLabelledBy={titleId}
      closesOnBackdrop={false}
      closesOnRequest={!isBusy}
      onClose={onRequestClose}
      onExitEnd={props.onExitEnd}
      className="mapper"
    >
      <div ref={shellRef} className="mapper-shell" onScrollCapture={rememberTopRow} {...focusHandlers}>
        <div className="mapper-scroll">
          {head}
          <div className="mapper-content">
            {tools !== undefined && <div className="mapper-tools">{tools}</div>}
            {banner !== undefined && <div className="mapper-banner">{banner}</div>}
            <div className="mapper-body" data-has-rows={hasRows || undefined}>
              {body}
            </div>
            {problemList}
          </div>
        </div>
        {footer}
      </div>
    </Dialog>
  )
}
