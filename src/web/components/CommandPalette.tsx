import './CommandPalette.css'
import { useEffect, useId, useRef, useState } from 'react'
import { findSelectedIndex, getActionText, getNextRowIndex } from '../palette'
import type { PaletteAction, PaletteRowData, PaletteTarget } from '../palette'
import { Button } from './Button'
import { Dialog } from './Dialog'
import { EmptyState } from './EmptyState'
import { Icon } from './Icon'
import { IconButton } from './IconButton'
import { KeyHint } from './KeyHint'
import { PaletteRow } from './PaletteRow'
import { Poster } from './Poster'
import { Tag } from './Tag'
import { usePendingValue } from './use-pending-value'

type CommandPaletteProps = {
  isOpen: boolean
  query: string
  /** The kind of the link in the text field, for the chip. Nothing for a text that is no valid link. */
  chipText: string | null
  /** The followed series that the palette adds a source to. Nothing for the palette of every other opening. */
  target: PaletteTarget | null
  rows: readonly PaletteRowData[]
  onQueryChange: (query: string) => void
  /**
   * Reports the action of a row. An action that opens a layer or moves the focus is reported after the palette
   * has left the screen. The file chooser is reported during the press, because a browser opens it only then.
   * The request for the torrent list is reported during the press too, and the palette stays open for its rows.
   */
  onRun: (action: PaletteAction) => void
  /** The button 'Search everything' removes the target. */
  onClearTarget: () => void
  onClose: () => void
}

export function CommandPalette(props: CommandPaletteProps) {
  const { isOpen, query, chipText, target, rows, onQueryChange, onRun, onClearTarget, onClose } = props
  const listId = useId()
  const textFieldRef = useRef<HTMLInputElement>(null)
  const isTargetSet = target !== null
  // A selection belongs to the text and to the target that it was made for. Every other text selects its first row.
  const [selection, setSelection] = useState<{ query: string; isTargetSet: boolean; actionText: string } | null>(null)
  const { setPendingValue: setPendingAction, onExitEnd } = usePendingValue(isOpen, onRun)
  const [wasOpen, setWasOpen] = useState(isOpen)
  const pointerPlace = useRef('')
  // The palette opens with its first row selected.
  if (wasOpen !== isOpen) {
    setWasOpen(isOpen)
    if (isOpen) setSelection(null)
  }

  const isSelectionKept = selection?.query === query && selection.isTargetSet === isTargetSet
  const keptActionText = isSelectionKept ? selection.actionText : null
  const selectedIndex = findSelectedIndex(rows, keptActionText)
  const selectedAction = selectedIndex === null ? null : rows[selectedIndex]!.action
  const select = (action: PaletteAction) => setSelection({ query, isTargetSet, actionText: getActionText(action) })
  // A row that is selected as the first row is kept like a row that the owner selected.
  // The torrent rows that arrive before it then do not take the selection.
  if (selectedAction !== null && getActionText(selectedAction) !== keptActionText) select(selectedAction)
  const getRowId = (index: number) => `${listId}-${index}`
  const selectedRowId = selectedIndex === null ? undefined : getRowId(selectedIndex)
  const noMatchText = `Nothing matches “${query.trim()}”. Paste a link, or search by the name of a series or of a torrent.`
  const resultText = rows.length === 1 ? '1 result' : `${rows.length} results`
  // The groups of the list. Each group holds the rows from its first row up to the first row of the next group.
  const groupStarts = rows.flatMap((row, index) => (row.group === rows[index - 1]?.group ? [] : [index]))

  useEffect(() => {
    if (selectedRowId !== undefined) document.getElementById(selectedRowId)?.scrollIntoView({ block: 'nearest' })
  }, [selectedRowId])

  function run(action: PaletteAction | null) {
    if (action === null) return
    if (action.kind !== 'loadTorrentList') onClose()
    if (action.kind === 'chooseFile' || action.kind === 'loadTorrentList') onRun(action)
    else setPendingAction(action)
  }

  return (
    <Dialog
      isOpen={isOpen}
      ariaLabel="Add or search"
      closesOnBackdrop
      className="command-palette"
      onClose={onClose}
      onExitEnd={onExitEnd}
    >
      <div
        className="command-palette-parts"
        // The keys act only in the text field. A press on a part that is no control would take the focus from it.
        onMouseDown={(event) => {
          if ((event.target as Element).closest('input, button') === null) event.preventDefault()
        }}
      >
        {/* The text field is the first control of the palette, so it gets the focus when the palette opens. */}
        <div className="command-palette-head">
          <Icon name="search" />
          <input
            ref={textFieldRef}
            type="text"
            role="combobox"
            aria-label="Link or search text"
            aria-autocomplete="list"
            aria-controls={listId}
            aria-expanded={rows.length > 0}
            aria-activedescendant={selectedRowId}
            placeholder="Paste a link or type a series title"
            autoComplete="off"
            spellCheck={false}
            value={query}
            onChange={(event) => onQueryChange(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
                event.preventDefault()
                const index = getNextRowIndex(rows, selectedIndex, event.key === 'ArrowDown' ? 1 : -1)
                const action = index === null ? null : rows[index]!.action
                if (action !== null) select(action)
              } else if (event.key === 'Enter') {
                event.preventDefault()
                if (selectedIndex !== null) run(rows[selectedIndex]!.action)
              }
            }}
          />
          {chipText !== null && <Tag kind="linkKind" text={chipText} />}
          <IconButton icon="close" ariaLabel="Close" onClick={onClose} />
        </div>
        {target !== null && (
          <div className="command-palette-target">
            <Poster url={target.posterUrl} alt="" size="lane" />
            <p>Adding a source to {target.seriesTitle}</p>
            <Button
              label="Search everything"
              variant="quiet"
              size={32}
              onClick={() => {
                // The button leaves with the bar, so the focus goes to the text field first.
                textFieldRef.current?.focus()
                onClearTarget()
              }}
            />
          </div>
        )}
        <div
          id={listId}
          className="command-palette-list"
          role="listbox"
          aria-label="Actions"
          hidden={rows.length === 0}
          // WebKit sends a mousemove to the row that a scroll moved under a resting pointer.
          // Only a pointer that changed its place selects a row.
          onMouseMoveCapture={(event) => {
            const place = `${event.screenX},${event.screenY}`
            if (place === pointerPlace.current) event.stopPropagation()
            pointerPlace.current = place
          }}
        >
          {groupStarts.map((start, groupIndex) => {
            const headingId = `${getRowId(start)}-heading`
            const groupRows = rows.slice(start, groupStarts[groupIndex + 1])
            return (
              <ul key={start} role="group" aria-labelledby={headingId}>
                {groupRows.map((row, indexInGroup) => {
                  const index = start + indexInGroup
                  return (
                    <PaletteRow
                      // Two rows can have the same texts, so the place in the list is the key.
                      key={index}
                      id={getRowId(index)}
                      label={row.label}
                      sub={row.sub}
                      icon={'icon' in row ? row.icon : undefined}
                      posterUrl={'posterUrl' in row ? row.posterUrl : undefined}
                      groupHeading={indexInGroup === 0 ? { id: headingId, text: row.group } : undefined}
                      isSelected={index === selectedIndex}
                      isDisabled={row.action === null}
                      onRun={() => run(row.action)}
                      onSelect={() => {
                        if (index !== selectedIndex && row.action !== null) select(row.action)
                      }}
                    />
                  )
                })}
              </ul>
            )
          })}
        </div>
        {/* The region stays in the palette, so assistive technology reads each new count and each text of no match. */}
        <div role="status">
          {rows.length === 0 ? (
            <EmptyState size="small" text={noMatchText} />
          ) : (
            query.trim() !== '' && <span className="visually-hidden">{resultText}</span>
          )}
        </div>
        <div className="command-palette-foot">
          <span>
            <KeyHint text="↑" />
            <KeyHint text="↓" />
            Move
          </span>
          <span>
            <KeyHint text="Enter" />
            Open
          </span>
          <span>Drop a .torrent file anywhere on the page</span>
        </div>
      </div>
    </Dialog>
  )
}
