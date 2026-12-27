import type { ToastContent } from './components/Toast'

export const COPIED_TOAST: ToastContent = { message: 'Copied the topic link.', tone: 'neutral', icon: 'copy' }

export const COPY_REFUSED_TOAST: ToastContent = {
  message: 'The browser did not allow copying. Open the topic page instead.',
  tone: 'bad',
  icon: 'alert',
}

/** Copies through a temporary text field and returns whether the browser accepted the copy. */
function copyThroughTextField(text: string): boolean {
  const focused = document.activeElement
  const field = document.createElement('textarea')
  field.value = text
  // A fixed place keeps the page from scrolling to the field.
  field.style.position = 'fixed'
  field.style.opacity = '0'
  // Everything outside an open modal dialog is inert, so the field goes inside the dialog that holds the focus.
  const parent = document.activeElement?.closest('dialog') ?? document.body
  parent.append(field)
  field.focus({ preventScroll: true })
  field.select()
  // Safari on a phone selects nothing with select() alone.
  field.setSelectionRange(0, text.length)
  let isCopied = false
  try {
    isCopied = document.execCommand('copy')
  } catch {
    // The browser refused the command.
  }
  field.remove()
  if (focused instanceof HTMLElement) focused.focus({ preventScroll: true })
  return isCopied
}

/** Copies the text and returns whether one of the two ways worked. */
export async function copyText(text: string): Promise<boolean> {
  try {
    // A page at a plain HTTP address has no clipboard interface, so this line throws there.
    await navigator.clipboard.writeText(text)
    return true
  } catch {
    return copyThroughTextField(text)
  }
}
