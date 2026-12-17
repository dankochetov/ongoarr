import './tree-rows.css'
import './FileRow.css'
import { useRef } from 'react'
import type { CSSProperties } from 'react'
import { CODE_ERROR_TEXTS, EXTRA_CAUSE_TEXTS, getDownloadNote } from '../file-rows'
import type { TreeFile } from '../file-tree'
import { formatSize } from '../formats'
import { getLineRowAttributes } from '../link-lines'
import type { MapperAction } from '../mapper-actions'
import type { MapperView, WrongCode } from '../mapper-files'
import { Button } from './Button'
import { Checkbox } from './Checkbox'
import { EpisodeCodeInput } from './EpisodeCodeInput'
import { EpisodePickerButton } from './EpisodePickerButton'
import { FileStateBadge } from './FileStateBadge'
import { LinkPort } from './LinkPort'
import { ReadingText } from './ReadingText'
import { Tag } from './Tag'
import { UnmappedReason } from './UnmappedReason'

type FileRowProps = {
  file: TreeFile
  depth: number
  /** The typed text of the code field when it holds a wrong code, with the cause of the error. */
  wrongCode?: WrongCode
  /** True when the last action changed the link or the tick of the file. The mapper sends a lost focus to this row. */
  isChanged?: boolean
  /** True after a press on the port of the row, until the row is disarmed. */
  isArmed?: boolean
  /** Disables every control of the row. */
  isDisabled?: boolean
  /** The tab index of every control of the row. The arrow keys of the file tree move between the rows. */
  tabIndex?: 0 | -1
  codeOptionsId: string
  /** In the lines view a video row ends with its port, and in the list view with the button of the episode picker. */
  view?: MapperView
  onAction: (action: MapperAction) => void
  onOpenPicker: () => void
  /** Reports the move of the pointer that starts a drag from the port of the row. */
  onDragStart?: (move: PointerEvent) => void
}

export function FileRow(props: FileRowProps) {
  const { file, depth, wrongCode, isChanged = false, isDisabled = false, codeOptionsId, onAction, onOpenPicker } = props
  const { onDragStart, tabIndex } = props
  const { view = 'list', isArmed = false } = props
  const { path, video } = file
  const rowRef = useRef<HTMLLIElement>(null)

  function keepThisOne() {
    // The button leaves with the conflict. The focus goes to the check box first, so that it stays in the row.
    rowRef.current?.querySelector('input')?.focus()
    onAction({ kind: 'keepThisOne', path })
  }

  return (
    <li
      ref={rowRef}
      className="tree-row file-row"
      aria-level={depth + 1}
      data-kind={file.kind}
      data-state={video?.state}
      data-selected={video?.isSelected || undefined}
      data-changed={isChanged || undefined}
      data-armed={isArmed || undefined}
      {...(video === null ? {} : getLineRowAttributes({ kind: 'file', id: path }))}
      style={{ '--depth': depth } as CSSProperties}
    >
      {video !== null && (
        <Checkbox
          isChecked={video.isSelected}
          isDisabled={isDisabled}
          tabIndex={tabIndex}
          ariaLabel={`Select ${file.name}`}
          onChange={() => onAction({ kind: 'toggleFile', path })}
        />
      )}
      <div className="tree-row-main">
        <span className="file-row-name" title={path}>
          {file.name}
        </span>
        <span className="tree-row-meta">
          {video !== null && <FileStateBadge state={video.state} />}
          {video?.firstVersionName != null && <Tag kind="note" text="Second version" />}
          <span className="tree-row-size">{formatSize(file.size)}</span>
          {file.kind !== 'video' && <span>{getDownloadNote(file.kind, file.videoName)}</span>}
          {video !== null && (
            <>
              <ReadingText
                readNumbers={video.readNumbers}
                absoluteNumbers={video.absoluteNumbers}
                digitCount={video.readDigitCount}
              />
              {video.reason !== null && <UnmappedReason reason={video.reason} />}
              {video.extraCause !== null && <span>{EXTRA_CAUSE_TEXTS[video.extraCause]}</span>}
              {video.firstVersionName !== null && <span>First version: {video.firstVersionName}</span>}
            </>
          )}
        </span>
        {video !== null && video.conflictNames.length > 0 && (
          <span className="file-row-conflict">
            <span>Also selected for the same episode: {video.conflictNames.join(', ')}</span>
            <Button
              label="Keep this one"
              variant="link"
              size={32}
              isDisabled={isDisabled}
              tabIndex={tabIndex}
              onClick={keepThisOne}
            />
          </span>
        )}
      </div>
      {video !== null && (
        <>
          <EpisodeCodeInput
            value={video.code ?? ''}
            wrongCode={wrongCode && { text: wrongCode.text, error: CODE_ERROR_TEXTS[wrongCode.cause] }}
            fileName={file.name}
            optionsId={codeOptionsId}
            isDisabled={isDisabled}
            tabIndex={tabIndex}
            onCommit={(text) => onAction({ kind: 'setCode', path, text })}
          />
          {view === 'lines' ? (
            <LinkPort
              variant="file"
              isLinked={video.code !== null}
              isArmed={isArmed}
              rowState={video.state === 'downloads' || video.state === 'conflict' ? video.state : 'other'}
              ariaLabel={`Link ${file.name} to an episode`}
              isDisabled={isDisabled}
              tabIndex={tabIndex}
              onArm={() => onAction({ kind: 'togglePort', port: { kind: 'file', id: path } })}
              onDragStart={onDragStart}
            />
          ) : (
            <EpisodePickerButton
              episode={null}
              ariaLabel={`Choose the episode for ${file.name}`}
              isDisabled={isDisabled}
              tabIndex={tabIndex}
              onOpen={onOpenPicker}
            />
          )}
        </>
      )}
    </li>
  )
}
