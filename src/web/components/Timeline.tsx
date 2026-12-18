import './Timeline.css'
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { CSSProperties } from 'react'
import type { FollowedMovie, FollowedSeries } from '../api'
import { buildTimeline } from '../timeline'
import type { TimelineEventData, TimelineLane } from '../timeline'
import { Button } from './Button'
import { IconButton } from './IconButton'
import { PlaceholderBlock } from './PlaceholderBlock'
import { Poster } from './Poster'
import { SectionHeader } from './SectionHeader'
import { TimelineEvent } from './TimelineEvent'
import { Tooltip, useTooltip } from './Tooltip'
import { useFocusFallback } from './use-focus-fallback'

type TimelineProps = {
  followedSeries: readonly FollowedSeries[]
  followedMovies: readonly FollowedMovie[]
  now: Date
  /** False before the first state answer. */
  isLoaded: boolean
  getPosterUrl: (seriesId: number) => string
  getMoviePosterUrl: (movieId: number) => string
  onJumpToSeries: (seriesId: number) => void
  onJumpToMovie: (movieId: number) => void
}

const MIN_COLUMN_WIDTH = 52
const MAX_DAY_COUNT = 15
const DAYS_PER_MOVE = 7
const DRAG_THRESHOLD_PX = 5
const MOVE_DURATION_MS = 200
const LINE_HEIGHT_PX = 16

type Drag = { pointerId: number; startX: number; startShift: number; isActive: boolean }

function getLaneKey(lane: TimelineLane): string {
  return `${lane.kind}:${lane.id}`
}

function getEventKey(lane: TimelineLane, event: TimelineEventData): string {
  return `${getLaneKey(lane)}:${event.code}`
}

export function Timeline(props: TimelineProps) {
  const { followedSeries, followedMovies, now, isLoaded } = props
  const { openKey, anchorRect, getTargetProps, tooltipPointerProps } = useTooltip<string>()
  const boxRef = useRef<HTMLDivElement>(null)
  const labelHeaderRef = useRef<HTMLTableCellElement>(null)
  const drag = useRef<Drag | null>(null)
  const isClickAfterDrag = useRef(false)
  const [size, setSize] = useState({ boxWidth: 0, labelWidth: 0 })
  const [requestedOffset, setRequestedOffset] = useState(0)
  const [isDragging, setIsDragging] = useState(false)
  // The distance in px between the scroll position and the resting position, which shows the window of days.
  const shownShift = useRef(0)
  const previousDayOffset = useRef(0)
  const animationFrame = useRef(0)
  const applyScroll = useRef(() => {})
  const currentRestScrollLeft = useRef(0)

  const fittingDayCount = Math.floor((size.boxWidth - size.labelWidth) / MIN_COLUMN_WIDTH)
  const dayCount = Math.min(Math.max(fittingDayCount, 1), MAX_DAY_COUNT)
  const columnWidth = (size.boxWidth - size.labelWidth) / dayCount
  const timeline = useMemo(
    () =>
      buildTimeline(followedSeries, followedMovies, now, {
        dayCount,
        dayOffset: requestedOffset,
        bufferDayCount: dayCount,
      }),
    [followedSeries, followedMovies, now, dayCount, requestedOffset],
  )
  const { dayOffset, minDayOffset, maxDayOffset, todayIndex, days, lanes } = timeline
  const restScrollLeft = dayCount * columnWidth
  const daysPerMove = Math.min(DAYS_PER_MOVE, dayCount)
  const isTodayRendered = todayIndex >= 0 && todayIndex < days.length

  const isBufferIndex = (index: number) => index < dayCount || index >= 2 * dayCount
  // Each write holds the offset between the limits, and the limits can have changed since the last write.
  const moveBy = useCallback(
    (dayDelta: number) =>
      setRequestedOffset((current) => {
        const held = Math.min(Math.max(current, minDayOffset), maxDayOffset)
        return Math.min(Math.max(held + dayDelta, minDayOffset), maxDayOffset)
      }),
    [minDayOffset, maxDayOffset],
  )
  const focusHandlers = useFocusFallback(() => boxRef.current)

  useLayoutEffect(() => {
    const [box, label] = [boxRef.current, labelHeaderRef.current]
    if (box === null || label === null) return
    const measure = () => {
      const [boxWidth, labelWidth] = [box.clientWidth, label.offsetWidth]
      setSize((current) =>
        current.boxWidth === boxWidth && current.labelWidth === labelWidth ? current : { boxWidth, labelWidth },
      )
    }
    measure()
    // The table can get its full width after the first scroll position, and the browser then clamps that position.
    const observer = new ResizeObserver(() => {
      measure()
      applyScroll.current()
    })
    observer.observe(box)
    observer.observe(box.querySelector('table')!)
    return () => observer.disconnect()
  }, [isLoaded])

  useEffect(() => () => cancelAnimationFrame(animationFrame.current), [])

  function animateToRest() {
    cancelAnimationFrame(animationFrame.current)
    const from = shownShift.current
    if (from === 0 || matchMedia('(prefers-reduced-motion: reduce)').matches) {
      shownShift.current = 0
      return
    }
    let startTime: number | undefined
    const tick = (time: number) => {
      startTime ??= time
      const progress = Math.min((time - startTime) / MOVE_DURATION_MS, 1)
      shownShift.current = from * (1 - progress) ** 3
      boxRef.current!.scrollLeft = currentRestScrollLeft.current + shownShift.current
      if (progress < 1) animationFrame.current = requestAnimationFrame(tick)
    }
    animationFrame.current = requestAnimationFrame(tick)
  }

  // The window of days starts after the buffer days. A new offset keeps the columns where they are on the screen
  // and then slides them to the new window. A drag in progress owns the scroll position.
  useLayoutEffect(() => {
    const box = boxRef.current
    if (box === null || drag.current?.isActive === true) return
    const dayDelta = dayOffset - previousDayOffset.current
    previousDayOffset.current = dayOffset
    if (dayDelta !== 0) {
      shownShift.current = Math.min(Math.max(shownShift.current - dayDelta * columnWidth, -restScrollLeft), restScrollLeft)
      animateToRest()
    }
    currentRestScrollLeft.current = restScrollLeft
    applyScroll.current = () => {
      box.scrollLeft = restScrollLeft + shownShift.current
    }
    applyScroll.current()
  })

  // A listener of the page is needed, because React adds its wheel listeners as passive ones.
  useEffect(() => {
    const box = boxRef.current
    if (box === null || columnWidth <= 0) return
    let sum = 0
    const onWheel = (event: WheelEvent) => {
      if (Math.abs(event.deltaX) <= Math.abs(event.deltaY)) return
      event.preventDefault()
      // Firefox reports a sideways step of a mouse wheel in lines.
      sum += event.deltaMode === 1 ? event.deltaX * LINE_HEIGHT_PX : event.deltaX
      const dayDelta = Math.trunc(sum / columnWidth)
      sum -= dayDelta * columnWidth
      if (dayDelta !== 0) moveBy(dayDelta)
    }
    box.addEventListener('wheel', onWheel, { passive: false })
    return () => box.removeEventListener('wheel', onWheel)
  }, [isLoaded, columnWidth, moveBy])

  const eventWithOpenTooltip = lanes
    .flatMap((lane) => lane.eventsByDay.flat().map((event) => ({ key: getEventKey(lane, event), event })))
    .find(({ key }) => key === openKey)?.event

  function moveDrag(clientX: number, pointerId: number, buttons: number) {
    const [box, current] = [boxRef.current!, drag.current]
    if (current === null || current.pointerId !== pointerId) return
    if (buttons === 0) {
      endDrag()
      return
    }
    const distance = clientX - current.startX
    if (!current.isActive) {
      if (Math.abs(distance) < DRAG_THRESHOLD_PX) return
      cancelAnimationFrame(animationFrame.current)
      current.isActive = true
      current.startShift = shownShift.current
      setIsDragging(true)
      box.setPointerCapture(pointerId)
    }
    const daysToEarlier = Math.min(dayOffset - minDayOffset, dayCount)
    const daysToLater = Math.min(maxDayOffset - dayOffset, dayCount)
    const shift = current.startShift - distance
    shownShift.current = Math.min(Math.max(shift, -daysToEarlier * columnWidth), daysToLater * columnWidth)
    box.scrollLeft = restScrollLeft + shownShift.current
  }

  function endDrag() {
    const current = drag.current
    drag.current = null
    if (current?.isActive !== true) return
    isClickAfterDrag.current = true
    // A touch drag or a canceled drag sends no click. The click of a mouse drag comes before this timer.
    setTimeout(() => {
      isClickAfterDrag.current = false
    })
    setIsDragging(false)
    const dayDelta = Math.round(shownShift.current / columnWidth)
    if (dayDelta === 0) {
      animateToRest()
    } else {
      moveBy(dayDelta)
    }
  }

  const boxStyle = {
    '--timeline-column-width': `${columnWidth}px`,
    '--timeline-day-count': dayCount,
    '--timeline-day-total': days.length,
    '--timeline-now': todayIndex + timeline.nowFraction,
  } as CSSProperties
  return (
    <section aria-labelledby="timeline-title" aria-busy={!isLoaded || undefined} {...focusHandlers}>
      <SectionHeader
        title="Release calendar"
        titleId="timeline-title"
        afterTitle={
          dayOffset !== 0 && <Button label="Today" size={32} onClick={() => setRequestedOffset(0)} />
        }
      />
      {!isLoaded ? (
        <PlaceholderBlock height={120} />
      ) : (
        <div className="timeline-frame">
          <div
            ref={boxRef}
            className="timeline-box"
            role="group"
            aria-label="Release calendar"
            tabIndex={-1}
            style={boxStyle}
            data-dragging={isDragging || undefined}
            onKeyDown={(event) => {
              const hasModifier = event.altKey || event.ctrlKey || event.metaKey || event.shiftKey
              if (hasModifier || (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight')) return
              event.preventDefault()
              moveBy(event.key === 'ArrowLeft' ? -daysPerMove : daysPerMove)
            }}
            onPointerDown={(event) => {
              isClickAfterDrag.current = false
              if (event.button !== 0) return
              drag.current = { pointerId: event.pointerId, startX: event.clientX, startShift: 0, isActive: false }
            }}
            onPointerMove={(event) => moveDrag(event.clientX, event.pointerId, event.buttons)}
            onPointerUp={endDrag}
            onPointerCancel={endDrag}
            onDragStart={(event) => event.preventDefault()}
            onClickCapture={(event) => {
              if (!isClickAfterDrag.current) return
              isClickAfterDrag.current = false
              event.stopPropagation()
            }}
          >
            <div className="timeline">
              <table>
                <thead>
                  <tr>
                    <th ref={labelHeaderRef} scope="col" className="timeline-label">
                      Title
                    </th>
                    {days.map((day, index) => {
                      const isBuffer = isBufferIndex(index)
                      return (
                        <th
                          key={index}
                          scope="col"
                          data-today={index === todayIndex || undefined}
                          aria-hidden={isBuffer || undefined}
                          inert={isBuffer}
                        >
                          <span className="timeline-weekday">{index === todayIndex ? 'Today' : day.weekday}</span>{' '}
                          <span className="timeline-date">{`${day.monthName} ${day.dayNumber}`}</span>
                        </th>
                      )
                    })}
                  </tr>
                </thead>
                <tbody>
                  {lanes.length === 0 && (
                    <tr>
                      <td colSpan={days.length + 1} className="timeline-empty">
                        <span>No followed episode or movie has a known date.</span>
                      </td>
                    </tr>
                  )}
                  {lanes.map((lane) => (
                    <tr key={getLaneKey(lane)}>
                      <th scope="row" className="timeline-label">
                        <span className="timeline-lane-label">
                          <Poster
                            url={lane.kind === 'series' ? props.getPosterUrl(lane.id) : props.getMoviePosterUrl(lane.id)}
                            alt=""
                            size="lane"
                          />
                          <span className="visually-hidden-when-narrow">{lane.title}</span>
                        </span>
                      </th>
                      {lane.eventsByDay.map((events, index) => {
                        const isBuffer = isBufferIndex(index)
                        return (
                          <td
                            key={index}
                            data-today={index === todayIndex || undefined}
                            aria-hidden={isBuffer || undefined}
                            inert={isBuffer}
                          >
                            {events.map((event) => {
                              const key = getEventKey(lane, event)
                              return (
                                <TimelineEvent
                                  key={key}
                                  code={event.code}
                                  status={event.status}
                                  isWatched={event.isWatched}
                                  ariaLabel={event.ariaLabel}
                                  isTooltipOpen={openKey === key}
                                  tooltipTargetProps={getTargetProps(key)}
                                  onJump={() =>
                                    lane.kind === 'series' ? props.onJumpToSeries(lane.id) : props.onJumpToMovie(lane.id)
                                  }
                                />
                              )
                            })}
                          </td>
                        )
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
              {lanes.length > 0 && isTodayRendered && <div className="timeline-now" aria-hidden="true" />}
            </div>
          </div>
          <IconButton
            className="timeline-arrow timeline-arrow-earlier"
            icon="arrowLeft"
            ariaLabel="Show earlier days"
            isDisabled={dayOffset <= minDayOffset}
            onClick={() => moveBy(-daysPerMove)}
          />
          <IconButton
            className="timeline-arrow timeline-arrow-later"
            icon="arrow"
            ariaLabel="Show later days"
            isDisabled={dayOffset >= maxDayOffset}
            onClick={() => moveBy(daysPerMove)}
          />
        </div>
      )}
      <Tooltip
        title={eventWithOpenTooltip?.tooltipTitle ?? ''}
        body={eventWithOpenTooltip?.tooltipBody ?? ''}
        anchorRect={eventWithOpenTooltip === undefined ? null : anchorRect}
        pointerProps={tooltipPointerProps}
      />
    </section>
  )
}
