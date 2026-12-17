import './IconButton.css'
import './Menu.css'
import { useEffect, useId, useRef } from 'react'
import { Icon } from './Icon'
import type { IconName } from './icons'
import { isFocusLost } from './use-focus-fallback'

export type MenuItem = {
  label: string
  icon: IconName
  isDisabled?: boolean
  isDanger?: boolean
  isBusy?: boolean
} & ({ kind: 'button'; onSelect: () => void } | { kind: 'link'; url: string })

type MenuProps = {
  triggerLabel: string
  items: MenuItem[]
  isOpen: boolean
  onOpenChange: (isOpen: boolean) => void
}

function canRun(item: HTMLElement): boolean {
  return item.getAttribute('aria-disabled') !== 'true'
}

/** The next item in the direction of the step that can run. The search starts at the focused item and wraps. */
function findNextItem(menu: HTMLElement, step: 1 | -1): HTMLElement | undefined {
  const items = [...menu.querySelectorAll<HTMLElement>('[role="menuitem"]')]
  const focusedIndex = items.indexOf(document.activeElement as HTMLElement)
  // From the trigger the up key goes to the last item.
  const fromIndex = focusedIndex === -1 && step === -1 ? 0 : focusedIndex
  return items
    .map((_, distance) => items[(fromIndex + (step + items.length) * (distance + 1)) % items.length]!)
    .find(canRun)
}

export function Menu({ triggerLabel, items, isOpen, onOpenChange }: MenuProps) {
  const menuRef = useRef<HTMLDivElement>(null)
  const triggerRef = useRef<HTMLButtonElement>(null)
  const wasOpen = useRef(false)
  const listId = useId()

  useEffect(() => {
    const menu = menuRef.current!
    if (isOpen) {
      findNextItem(menu, 1)?.focus()
    } else if (wasOpen.current) {
      // The focused item is gone, or a click on plain content took the focus. The focus must not stay on the document.
      // A control that the owner moved to keeps the focus.
      if (isFocusLost((focused) => focused.matches('dialog') || menu.contains(focused))) triggerRef.current!.focus()
    }
    wasOpen.current = isOpen
  }, [isOpen])

  useEffect(() => {
    if (!isOpen) return
    const closeWhenOutside = (event: Event) => {
      if (!menuRef.current!.contains(event.target as Node)) onOpenChange(false)
    }
    // The focus moves to a control outside the menu, for example to the button of another menu.
    document.addEventListener('focusin', closeWhenOutside)
    document.addEventListener('click', closeWhenOutside)
    return () => {
      document.removeEventListener('focusin', closeWhenOutside)
      document.removeEventListener('click', closeWhenOutside)
    }
  }, [isOpen, onOpenChange])

  /**
   * The trigger gets the focus before a callback runs.
   * A layer that the callback opens then returns the focus to the trigger.
   */
  function closeWithFocusOnTrigger() {
    triggerRef.current!.focus()
    onOpenChange(false)
  }

  return (
    <div
      ref={menuRef}
      className="menu"
      onKeyDown={(event) => {
        if (!isOpen) return
        if (event.key === 'Escape') {
          // A dialog around the menu stays open.
          event.preventDefault()
          event.stopPropagation()
          closeWithFocusOnTrigger()
        } else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
          event.preventDefault()
          findNextItem(event.currentTarget, event.key === 'ArrowDown' ? 1 : -1)?.focus()
        }
      }}
    >
      <button
        ref={triggerRef}
        type="button"
        className="icon-button"
        aria-label={triggerLabel}
        aria-haspopup="menu"
        aria-expanded={isOpen}
        aria-controls={isOpen ? listId : undefined}
        onClick={() => onOpenChange(!isOpen)}
      >
        <Icon name="more" />
      </button>
      {isOpen && (
        <div
          id={listId}
          className="menu-list"
          role="menu"
          aria-label={triggerLabel}
          // A press on the edge of the list would take the focus from the item, and the keys would stop working.
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) event.preventDefault()
          }}
        >
          {items.map((item) => {
            // An item that cannot run keeps the focus.
            // It is disabled only for assistive technology, and it ignores clicks.
            const isEnabled = item.isDisabled !== true && item.isBusy !== true
            const content = (
              <>
                <Icon name={item.isBusy ? 'refresh' : item.icon} isSpinning={item.isBusy} />
                {item.label}
              </>
            )
            const itemProps = {
              role: 'menuitem',
              className: 'menu-item',
              'data-danger': item.isDanger || undefined,
              'aria-disabled': !isEnabled || undefined,
              'aria-busy': item.isBusy || undefined,
            }
            return item.kind === 'link' ? (
              <a
                key={item.label}
                {...itemProps}
                href={item.url}
                target="_blank"
                rel="noreferrer"
                onClick={(event) => {
                  if (isEnabled) closeWithFocusOnTrigger()
                  else event.preventDefault()
                }}
                // A link reacts to Enter only, and the menu pattern expects Space to run an item too.
                onKeyDown={(event) => {
                  if (event.key !== ' ') return
                  event.preventDefault()
                  event.currentTarget.click()
                }}
              >
                {content}
              </a>
            ) : (
              <button
                key={item.label}
                {...itemProps}
                type="button"
                onClick={() => {
                  if (!isEnabled) return
                  closeWithFocusOnTrigger()
                  item.onSelect()
                }}
              >
                {content}
              </button>
            )
          })}
        </div>
      )}
    </div>
  )
}
