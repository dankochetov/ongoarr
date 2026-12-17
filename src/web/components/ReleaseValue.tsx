import './ReleaseValue.css'
import type { FactState } from '../../shared/release-facts'
import { Tag } from './Tag'
import { Tooltip, useTooltip } from './Tooltip'

type ReleaseValueProps = {
  text: string
  state: FactState
  /** What gave an assumed value, such as 'rutracker tag Sub (Rus)'. */
  origin: string | null
}

const STATE_TEXTS: Record<FactState, string> = { detected: 'detected', assumed: 'assumed', unknown: 'not known' }

/**
 * One value of a release in the look of its state. The only action of an assumed value is the tooltip with its
 * origin.
 */
export function ReleaseValue({ text, state, origin }: ReleaseValueProps) {
  const { anchorRect, getTargetProps, tooltipPointerProps } = useTooltip<true>()
  if (state !== 'assumed' || origin === null) {
    return (
      <span className="release-value" data-state={state}>
        <Tag kind="note" text={text} />
        <span className="visually-hidden">, {STATE_TEXTS[state]}</span>
      </span>
    )
  }
  const body = `Assumed from the ${origin}.`
  return (
    <>
      <button
        type="button"
        className="release-value"
        data-state="assumed"
        aria-label={`${text}. ${body}`}
        {...getTargetProps(true)}
      >
        <Tag kind="note" text={text} />
      </button>
      <Tooltip title={text} body={body} anchorRect={anchorRect} pointerProps={tooltipPointerProps} />
    </>
  )
}
