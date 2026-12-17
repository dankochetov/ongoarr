import './KeyHint.css'

type KeyHintProps = {
  /** The key name. The command sign stands before it when hasCommandSign is true. */
  text: string
  hasCommandSign?: boolean
}

export function KeyHint({ text, hasCommandSign = false }: KeyHintProps) {
  return (
    <kbd className="key-hint" data-command={hasCommandSign || undefined}>
      {hasCommandSign && (
        <>
          {/* Every line stands on whole pixels, because the sign is 9 px high and a blurred loop would close. */}
          <svg className="key-hint-command" viewBox="0 0 10 10" aria-hidden="true">
            <path d="M3.5 3.5H5.5V5.5H3.5ZM3.5 3.5V2A1.5 1.5 0 1 0 2 3.5ZM5.5 3.5H7A1.5 1.5 0 1 0 5.5 2ZM5.5 5.5V7A1.5 1.5 0 1 0 7 5.5ZM3.5 5.5H2A1.5 1.5 0 1 0 3.5 7Z" />
          </svg>
          <span className="visually-hidden">Command </span>
        </>
      )}
      {text}
    </kbd>
  )
}
