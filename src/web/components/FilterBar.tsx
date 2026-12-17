import type { Filter } from '../series-states'
import { SegmentedControl } from './SegmentedControl'
import type { SegmentedItem } from './SegmentedControl'

/** The filter choices in the order of the bar. */
const FILTER_LABELS: Record<Filter, string> = {
  all: 'All series',
  attention: 'Needs attention',
  downloading: 'Downloading',
  waiting: 'Waiting for a source',
  upToDate: 'Up to date',
}

type FilterBarProps = {
  filter: Filter
  /** The count of each choice, or nothing before the first state answer. */
  counts: Record<Filter, number> | null
  onChange: (filter: Filter) => void
}

export function FilterBar({ filter, counts, onChange }: FilterBarProps) {
  const items = (Object.keys(FILTER_LABELS) as Filter[]).map((key): SegmentedItem => {
    const item = { key, label: FILTER_LABELS[key] }
    if (counts === null) return item
    return { ...item, count: counts[key], tone: key === 'attention' && counts[key] > 0 ? 'bad' : 'default' }
  })
  return (
    <SegmentedControl
      items={items}
      selectedKey={filter}
      ariaLabel="Filter series"
      // A click on the pressed button selects 'All series'.
      onSelect={(key) => onChange(key === filter ? 'all' : (key as Filter))}
    />
  )
}
