import './SmallLabel.css'

type SmallLabelProps = {
  text: string
  tone: 'accent' | 'muted'
}

export function SmallLabel({ text, tone }: SmallLabelProps) {
  return (
    <span className="small-label" data-tone={tone}>
      {text}
    </span>
  )
}
