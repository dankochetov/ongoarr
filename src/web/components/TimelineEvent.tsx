import './TimelineEvent.css'
import './status-looks.css'
import { useRef } from 'react'
import type { EpisodeStatus } from '../api'
import type { TooltipTargetProps } from './Tooltip'
import { WatchedCheck } from './WatchedCheck'

type TimelineEventProps = {
  /** The full episode code, for example 'S02E07'. */
  code: string
  status: EpisodeStatus
  /** A user watched the episode. Only a watched episode shows the checkmark. */
  isWatched?: boolean
  ariaLabel: string
  isTooltipOpen: boolean
  /** The props from the tooltip group of the event. The group draws the tooltip. */
  tooltipTargetProps: TooltipTargetProps
  onJump: () => void
}

export function TimelineEvent(props: TimelineEventProps) {
  const { code, status, isWatched, ariaLabel, isTooltipOpen, tooltipTargetProps, onJump } = props
  // A press without a mouse is a tap. The keyboard sends a click without a press.
  const press = useRef<{ isTap: boolean; wasTooltipOpen: boolean } | null>(null)
  return (
    <button
      type="button"
      className="timeline-event status-look"
      data-status={status}
      aria-label={ariaLabel}
      {...tooltipTargetProps}
      onPointerDown={(event) => {
        press.current = { isTap: event.pointerType !== 'mouse', wasTooltipOpen: isTooltipOpen }
      }}
      onPointerCancel={() => {
        press.current = null
      }}
      onClick={(event) => {
        // The first tap on an event only opens its tooltip, and a tap on an event with an open tooltip jumps.
        // A click of the keyboard has no detail and always jumps, also when a drag left a press behind.
        const isFirstTap = event.detail !== 0 && press.current?.isTap === true && !press.current.wasTooltipOpen
        press.current = null
        if (!isFirstTap) onJump()
      }}
    >
      {code}
      {isWatched && <WatchedCheck />}
    </button>
  )
}
