import './Tooltip.css'
import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react'
import type { FocusEvent, PointerEvent } from 'react'
import { getTooltipPlace } from '../tooltip-place'
import { TopLayerPortal } from './TopLayerPortal'

type TooltipProps = {
  title: string
  body: string
  /** The rectangle of the target in the window. Without it the tooltip is hidden. */
  anchorRect: DOMRect | null
  /** The props from the group of the targets, so that a mouse pointer can rest on the tooltip. */
  pointerProps: TooltipPointerProps
}

/**
 * The tooltip is hidden from assistive technology and has no tooltip role.
 * Its text reaches assistive technology through the accessible name of its target.
 */
export function Tooltip({ title, body, anchorRect, pointerProps }: TooltipProps) {
  const tooltipRef = useRef<HTMLDivElement>(null)
  const [place, setPlace] = useState<{ left: number; top: number } | null>(null)

  // The place needs the size of the tooltip, so the tooltip is drawn one time without being visible.
  // A font that loads later changes the size, so the place follows every change of the size.
  useLayoutEffect(() => {
    const tooltip = tooltipRef.current
    if (anchorRect === null || tooltip === null) return
    const updatePlace = () => setPlace(getTooltipPlace(anchorRect, tooltip.getBoundingClientRect(), window.innerWidth))
    updatePlace()
    const observer = new ResizeObserver(updatePlace)
    observer.observe(tooltip)
    return () => observer.disconnect()
  }, [anchorRect, title, body])

  if (anchorRect === null) return null
  return (
    <TopLayerPortal>
      <div
        ref={tooltipRef}
        className="tooltip"
        aria-hidden="true"
        style={place === null ? { visibility: 'hidden' } : place}
        {...pointerProps}
      >
        <b>{title}</b>
        <span>{body}</span>
      </div>
    </TopLayerPortal>
  )
}

type OpenTooltip<Key> = { key: Key; target: Element; anchorRect: DOMRect }

/** The event that a group of targets sends when it opens its tooltip. Its detail is the id of the group. */
const OPEN_EVENT = 'ongoarr-tooltip-open'

/** The time that a mouse pointer has to cross the gap of 8 px between the target and its tooltip. */
const CLOSE_DELAY_MS = 150

/**
 * The open tooltip of a group of targets. A mouse pointer opens it on hover, the keyboard on focus, and a tap
 * opens and closes it. A tap outside the targets, a scroll that moves the target and Escape close it.
 * A tooltip that a mouse pointer opened stays open while the pointer is over the target or over the tooltip.
 */
export function useTooltip<Key>() {
  const [tooltip, setTooltip] = useState<OpenTooltip<Key> | null>(null)
  const groupId = useId()
  const closeTimer = useRef<number | undefined>(undefined)
  const cancelClose = () => window.clearTimeout(closeTimer.current)
  const closeLater = (close: () => void) => {
    cancelClose()
    closeTimer.current = window.setTimeout(close, CLOSE_DELAY_MS)
  }
  useEffect(() => cancelClose, [])

  useEffect(() => {
    if (tooltip === null) return
    const close = () => setTooltip(null)
    // The event of a scroll arrives some frames after the scroll, also after the scroll that showed a focused target.
    const closeWhenTargetMoved = () => {
      const { left, top } = tooltip.target.getBoundingClientRect()
      if (left !== tooltip.anchorRect.left || top !== tooltip.anchorRect.top) close()
    }
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      // Escape closes only what is on top. A dialog around the target stays open.
      event.preventDefault()
      event.stopPropagation()
      close()
    }
    const closeOnPressOutside = (event: Event) => {
      if (event.target instanceof Element && event.target.closest('[data-tooltip-target]') === null) close()
    }
    // Only one tooltip of the page is open. The tooltip of another group closes this one.
    const closeForOtherGroup = (event: Event) => {
      if (event instanceof CustomEvent && event.detail !== groupId) close()
    }
    // A scroll event does not bubble, so the capture phase catches the scroll of every part of the window.
    window.addEventListener('scroll', closeWhenTargetMoved, true)
    document.addEventListener('keydown', closeOnEscape, true)
    document.addEventListener('pointerdown', closeOnPressOutside)
    document.addEventListener(OPEN_EVENT, closeForOtherGroup)
    return () => {
      window.removeEventListener('scroll', closeWhenTargetMoved, true)
      document.removeEventListener('keydown', closeOnEscape, true)
      document.removeEventListener('pointerdown', closeOnPressOutside)
      document.removeEventListener(OPEN_EVENT, closeForOtherGroup)
    }
  }, [tooltip, groupId])

  // A new draw of the page can remove the target or move it. The tooltip closes with its target and follows it.
  useLayoutEffect(() => {
    if (tooltip === null) return
    if (!tooltip.target.isConnected) {
      setTooltip(null)
      return
    }
    const anchorRect = tooltip.target.getBoundingClientRect()
    if (anchorRect.left !== tooltip.anchorRect.left || anchorRect.top !== tooltip.anchorRect.top) {
      setTooltip({ ...tooltip, anchorRect })
    }
  })

  function getTargetProps(key: Key) {
    const openAt = (target: Element) => {
      cancelClose()
      document.dispatchEvent(new CustomEvent(OPEN_EVENT, { detail: groupId }))
      setTooltip({ key, target, anchorRect: target.getBoundingClientRect() })
    }
    // Another target of the group can have the open tooltip by now. Only the tooltip of this target closes.
    const closeOwn = () => setTooltip((current) => (current?.key === key ? null : current))
    return {
      'data-tooltip-target': '',
      onPointerEnter: (event: PointerEvent) => {
        if (event.pointerType === 'mouse') openAt(event.currentTarget)
      },
      onPointerLeave: (event: PointerEvent) => {
        if (event.pointerType === 'mouse') closeLater(closeOwn)
      },
      // A tap opens the tooltip, and a second tap on the same target closes it.
      onPointerUp: (event: PointerEvent) => {
        if (event.pointerType === 'mouse') return
        if (tooltip?.key === key) closeOwn()
        else openAt(event.currentTarget)
      },
      // A press gives the focus too. Only the focus of the keyboard opens the tooltip.
      onFocus: (event: FocusEvent) => {
        if (event.currentTarget.matches(':focus-visible')) openAt(event.currentTarget)
      },
      onBlur: closeOwn,
    }
  }

  const tooltipPointerProps = {
    onPointerEnter: (event: PointerEvent) => {
      if (event.pointerType === 'mouse') cancelClose()
    },
    onPointerLeave: (event: PointerEvent) => {
      if (event.pointerType === 'mouse') closeLater(() => setTooltip(null))
    },
  }

  return {
    openKey: tooltip?.key ?? null,
    anchorRect: tooltip?.anchorRect ?? null,
    getTargetProps,
    tooltipPointerProps,
  }
}

type TooltipPointerProps = ReturnType<typeof useTooltip>['tooltipPointerProps']

/** The props that connect a target with the tooltip of its group. */
export type TooltipTargetProps = ReturnType<ReturnType<typeof useTooltip>['getTargetProps']>
