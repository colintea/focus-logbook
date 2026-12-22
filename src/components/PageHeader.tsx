import type { ReactNode } from 'react'

export interface PageHeaderProps {
  readonly title: string
  /** The page's 26 px icon, on Today, History, a tag and Settings. */
  readonly icon?: ReactNode
  /** An id for the title, where something is labelled by it. */
  readonly titleId?: string
  /** What sits at the right of the title: the History page's tag filter. */
  readonly children?: ReactNode
}

/**
 * The start of every page: its icon and its title, in the same place on each
 * (handoff 3.2, 4). The title can take keyboard focus from the shell, when a
 * change of page takes away what had it (spec 6.8); it is no Tab stop.
 */
export function PageHeader({ title, icon, titleId, children }: PageHeaderProps) {
  return (
    <header className="page-header">
      <div className="page-heading">
        {icon}
        <h1 id={titleId} className="page-title" tabIndex={-1}>
          {title}
        </h1>
      </div>
      {children}
    </header>
  )
}
