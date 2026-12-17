import { useState } from 'react'
import type { FocusEvent, KeyboardEvent } from 'react'
import { findCellForKey } from '../episode-grid'

/**
 * The index of the control that a key moves the focus to, or nothing for a key that the group leaves to the
 * browser. An index outside the group moves nothing, and the key still does nothing else.
 */
export type FocusMove = (controls: readonly HTMLElement[], index: number, key: string) => number | undefined

/** For each key of the table, the index of the control that the key moves the focus to. */
export function getKeyStepMove(
  keySteps: Readonly<Record<string, (index: number, lastIndex: number) => number>>,
): FocusMove {
  return (controls, index, key) => keySteps[key]?.(index, controls.length - 1)
}

/**
 * An arrow key moves the focus to the nearest control in its direction, by the places of the controls. A key that
 * finds no control there is left to the browser.
 */
export function getGridMove(getPlace: (control: HTMLElement) => { left: number; top: number }): FocusMove {
  return (controls, index, key) => {
    const targetIndex = findCellForKey(controls.map(getPlace), index, key)
    return controls[targetIndex] === undefined ? undefined : targetIndex
  }
}

type ArrowKeyFocusOptions<Id> = {
  /** The controls of the group that the keys move between. The default is every button of the group. */
  controlSelector?: string
  /** The stop that a control belongs to. The default is the id at the place of the control among the controls. */
  getStopId?: (control: HTMLElement) => Id | undefined
  /** A stop that stays the stop of the Tab key, whatever control had the focus last. */
  fixedStop?: Id
}

/**
 * Makes a group of controls one stop of the Tab key. The keys move the focus between the controls, and the Tab key
 * enters the group at the stop that had the focus last, or at the first stop. The ids name the stops in their order
 * on the page. The caller gives every control of a stop the tab index of that stop.
 */
export function useArrowKeyFocus<Id extends string | number>(
  ids: readonly Id[],
  move: FocusMove,
  options: ArrowKeyFocusOptions<Id> = {},
) {
  const { controlSelector = 'button', getStopId, fixedStop } = options
  const [lastFocusedId, setLastFocusedId] = useState<Id>()
  const tabStop = fixedStop ?? ids.find((id) => id === lastFocusedId) ?? ids[0]
  const getControls = (group: HTMLElement) => [...group.querySelectorAll<HTMLElement>(controlSelector)]

  function moveFocus(event: KeyboardEvent<HTMLElement>) {
    // A key with Alt, Ctrl or Cmd belongs to the browser, for example the step back in the history.
    if (event.altKey || event.ctrlKey || event.metaKey) return
    const controls = getControls(event.currentTarget)
    const index = controls.indexOf(event.target as HTMLElement)
    const targetIndex = index === -1 ? undefined : move(controls, index, event.key)
    if (targetIndex === undefined) return
    event.preventDefault()
    controls[targetIndex]?.focus()
  }

  function noteFocusedControl(event: FocusEvent<HTMLElement>) {
    const control = event.target as HTMLElement
    setLastFocusedId(getStopId ? getStopId(control) : ids[getControls(event.currentTarget).indexOf(control)])
  }

  return {
    getTabIndex: (id: Id): 0 | -1 => (id === tabStop ? 0 : -1),
    groupProps: { onKeyDown: moveFocus, onFocus: noteFocusedControl },
  }
}
