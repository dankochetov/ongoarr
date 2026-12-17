import './MapperListView.css'
import type { ReactNode } from 'react'
import { ProgressBar } from './ProgressBar'

type MapperListViewProps = {
  fileTree: ReactNode
  /** True while the preview loads again. The rows of the preview before stay visible for that time. */
  isLoading?: boolean
}

export function MapperListView({ fileTree, isLoading = false }: MapperListViewProps) {
  return (
    <div className="mapper-list-view" data-loading={isLoading || undefined}>
      {isLoading && <ProgressBar fraction={null} ariaLabel="Loading the preview again" />}
      {fileTree}
    </div>
  )
}
