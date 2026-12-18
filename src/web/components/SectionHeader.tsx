import './SectionHeader.css'
import type { ReactNode, Ref } from 'react'

type SectionHeaderProps = {
  title: string
  /** The section around the header names itself by this id. */
  titleId: string
  /** The page moves the focus to the title through this ref when the control that had the focus disappears. */
  titleRef?: Ref<HTMLHeadingElement>
  /** A part that stands beside the title, like a button that resets a view. */
  afterTitle?: ReactNode
  /** A part that stands at the end of the header, like the legend. */
  aside?: ReactNode
}

export function SectionHeader({ title, titleId, titleRef, afterTitle, aside }: SectionHeaderProps) {
  return (
    <div className="section-header">
      <div className="section-header-title">
        <h2 id={titleId} ref={titleRef} tabIndex={-1}>
          {title}
        </h2>
        {afterTitle}
      </div>
      {aside}
    </div>
  )
}
