import { useLayoutEffect, useState, useSyncExternalStore } from 'react'
import type { ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { isFocusLost } from './use-focus-fallback'

// The open modal dialogs in the order in which they were opened. The last one is the topmost.
const openDialogs: HTMLDialogElement[] = []
const settledDialogs = new Set<HTMLDialogElement>()
const subscribers = new Set<() => void>()

function notifySubscribers() {
  for (const notify of subscribers) notify()
}

/**
 * Records that a modal dialog opened or that its exit started.
 * The entry and the exit can move and fade a dialog, and its content moves and fades with it.
 * A dialog therefore holds the top layer children only between the end of its entry and the start of its exit.
 */
export function setDialogOpen(dialog: HTMLDialogElement, isOpen: boolean): void {
  const index = openDialogs.indexOf(dialog)
  if (isOpen === (index !== -1)) return
  if (!isOpen) {
    openDialogs.splice(index, 1)
    settledDialogs.delete(dialog)
    notifySubscribers()
    return
  }
  openDialogs.push(dialog)
  Promise.allSettled(dialog.getAnimations().map((animation) => animation.finished)).then(() => {
    if (!openDialogs.includes(dialog)) return
    settledDialogs.add(dialog)
    notifySubscribers()
  })
}

/** A dialog that leaves with its exit animation no longer counts as open. */
export function hasOpenDialog(): boolean {
  return openDialogs.length > 0
}

/** True when the element is inside the topmost open dialog. A dialog under another dialog gets no key of the owner. */
export function isInTopDialog(element: Element): boolean {
  return openDialogs.at(-1)?.contains(element) ?? false
}

/** The first control that can take the focus. A closed dialog inside the searched part holds no such control. */
export const FIRST_CONTROL_SELECTOR =
  'button:enabled:not(dialog:not([open]) *), a[href]:not(dialog:not([open]) *)'

/**
 * A dialog that closes returns the focus to the control that had it before. When that control is gone, the focus
 * falls to the page body. Under another open dialog it goes to the first control of that dialog instead,
 * so that the keys of the owner still reach the open dialog.
 */
export function sendLostFocusToTopDialog(closedDialog: HTMLDialogElement): void {
  // The browser takes the focus from a control of the closed dialog only when it draws the page the next time.
  if (!isFocusLost((focused) => closedDialog.contains(focused))) return
  openDialogs.at(-1)?.querySelector<HTMLElement>(FIRST_CONTROL_SELECTOR)?.focus()
}

function subscribe(notify: () => void): () => void {
  subscribers.add(notify)
  return () => subscribers.delete(notify)
}

function getTopLayer(): HTMLElement {
  return openDialogs.findLast((dialog) => settledDialogs.has(dialog)) ?? document.body
}

/**
 * Draws its children inside the topmost open dialog that stands still, or in the page when no dialog does.
 * A modal dialog covers everything outside it and takes its input away, whatever stacking value it has.
 * The children must have a fixed position, because they are not in the place where the component stands.
 */
export function TopLayerPortal({ children }: { children: ReactNode }) {
  const topLayer = useSyncExternalStore(subscribe, getTopLayer)
  // One element holds the children for the whole life of the component, so a change of the layer keeps their state.
  const [host] = useState(() => {
    const element = document.createElement('div')
    element.style.display = 'contents'
    return element
  })

  useLayoutEffect(() => {
    // moveBefore keeps the animations and the focus of the children. In a browser without it the move
    // starts every animation again, so a toast enters again and its time starts again.
    if (host.isConnected && 'moveBefore' in topLayer) topLayer.moveBefore(host, null)
    else topLayer.append(host)
  }, [topLayer, host])

  useLayoutEffect(() => () => host.remove(), [host])

  return createPortal(children, host)
}
