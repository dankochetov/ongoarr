import './NumberingLine.css'
import { getNumberingLine } from '../numbering-line'
import type { NumberingFacts } from '../numbering-line'

export function NumberingLine(props: NumberingFacts) {
  return <p className="numbering-line">{getNumberingLine(props)}</p>
}
