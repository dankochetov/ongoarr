import './FactList.css'

export type Fact = {
  value: string
  caption: string
  /** With an address the value is a link that opens in a new tab. */
  link?: string
  tone?: 'default' | 'bad'
}

type FactListProps = {
  items: readonly Fact[]
  size?: 'sm' | 'md'
}

/** Each value stands above its caption. */
export function FactList({ items, size = 'sm' }: FactListProps) {
  return (
    <dl className="fact-list" data-size={size}>
      {items.map(({ value, caption, link, tone = 'default' }) => (
        <div key={caption} data-tone={tone}>
          <dt>{caption}</dt>
          <dd>
            {link === undefined ? (
              value
            ) : (
              <a href={link} target="_blank" rel="noreferrer">
                {value}
              </a>
            )}
          </dd>
        </div>
      ))}
    </dl>
  )
}
