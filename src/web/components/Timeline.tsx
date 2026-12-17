import './Timeline.css'
import { useEffect, useLayoutEffect, useRef } from 'react'
import type { CSSProperties } from 'react'
import type { TimelineDay, TimelineLane } from '../timeline'
import { PlaceholderBlock } from './PlaceholderBlock'
import { Poster } from './Poster'
import { TimelineEvent } from './TimelineEvent'
import { Tooltip, useTooltip } from './Tooltip'

export type TimelineLaneView = TimelineLane & { posterUrl: string }

type TimelineProps = {
  days: readonly TimelineDay[]
  todayIndex: number
  /** The part of today that has passed, from 0 to 1. */
  nowFraction: number
  lanes: readonly TimelineLaneView[]
  /** False before the first state answer. */
  isLoaded: boolean
  onJump: (seriesId: number) => void
}

function getEventKey(lane: TimelineLaneView, code: string): string {
  return `${lane.seriesId}:${code}`
}

export function Timeline({ days, todayIndex, nowFraction, lanes, isLoaded, onJump }: TimelineProps) {
  const { openKey, anchorRect, getTargetProps, tooltipPointerProps } = useTooltip<string>()
  const boxRef = useRef<HTMLDivElement>(null)
  const labelHeaderRef = useRef<HTMLTableCellElement>(null)
  const todayHeaderRef = useRef<HTMLTableCellElement>(null)
  const eventWithOpenTooltip = lanes
    .flatMap((lane) => lane.eventsByDay.flat().map((event) => ({ key: getEventKey(lane, event.code), event })))
    .find(({ key }) => key === openKey)?.event

  /** Puts today's column into the middle of the days that the box shows. A box that needs no scroll stays as it is. */
  function showToday() {
    const [box, label, today] = [boxRef.current, labelHeaderRef.current, todayHeaderRef.current]
    if (box === null || label === null || today === null) return
    const shownDaysWidth = box.clientWidth - label.offsetWidth
    box.scrollLeft = today.offsetLeft - label.offsetWidth - (shownDaysWidth - today.offsetWidth) / 2
  }

  // The scroll starts with today in view, before the first paint. New data never moves the scroll.
  useLayoutEffect(showToday, [isLoaded])

  // A new width of the box, for example of a phone that was turned, can put today's column outside the box.
  // A new height comes with new data, which never moves the scroll.
  useEffect(() => {
    const box = boxRef.current
    if (box === null) return
    let width = box.clientWidth
    const observer = new ResizeObserver(() => {
      if (box.clientWidth === width) return
      width = box.clientWidth
      showToday()
    })
    observer.observe(box)
    return () => observer.disconnect()
  }, [isLoaded])

  if (!isLoaded) return <PlaceholderBlock height={120} />
  const nowPlace = { '--timeline-now': (todayIndex + nowFraction) / days.length } as CSSProperties
  return (
    <div ref={boxRef} className="timeline-box" role="group" aria-label="Timeline">
      <div className="timeline">
        <table>
          <thead>
            <tr>
              <th ref={labelHeaderRef} scope="col" className="timeline-label">
                Series
              </th>
              {days.map((day, index) => (
                <th
                  key={index}
                  ref={index === todayIndex ? todayHeaderRef : undefined}
                  scope="col"
                  data-today={index === todayIndex || undefined}
                >
                  <span className="timeline-weekday">{index === todayIndex ? 'Today' : day.weekday}</span>{' '}
                  <span className="timeline-day-number">{day.dayNumber}</span>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {lanes.length === 0 && (
              <tr>
                <td colSpan={days.length + 1} className="timeline-empty">
                  No followed episode airs in these two weeks.
                </td>
              </tr>
            )}
            {lanes.map((lane) => (
              <tr key={lane.seriesId}>
                <th scope="row" className="timeline-label">
                  <span className="timeline-lane-label">
                    <Poster url={lane.posterUrl} alt="" size="lane" />
                    <span>{lane.title}</span>
                  </span>
                </th>
                {lane.eventsByDay.map((events, index) => (
                  <td key={index} data-today={index === todayIndex || undefined}>
                    {events.map((event) => {
                      const key = getEventKey(lane, event.code)
                      return (
                        <TimelineEvent
                          key={key}
                          code={event.code}
                          status={event.status}
                          isWatched={event.isWatched}
                          ariaLabel={event.ariaLabel}
                          isTooltipOpen={openKey === key}
                          tooltipTargetProps={getTargetProps(key)}
                          onJump={() => onJump(lane.seriesId)}
                        />
                      )
                    })}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
        {lanes.length > 0 && <div className="timeline-now" aria-hidden="true" style={nowPlace} />}
      </div>
      <Tooltip
        title={eventWithOpenTooltip?.tooltipTitle ?? ''}
        body={eventWithOpenTooltip?.tooltipBody ?? ''}
        anchorRect={eventWithOpenTooltip === undefined ? null : anchorRect}
        pointerProps={tooltipPointerProps}
      />
    </div>
  )
}
