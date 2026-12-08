import { usePageTitle } from './usePageTitle.ts'

type PlaceholderPageProps = { title: string; message: string }

/** Stand-in for a page that later slices build. */
export function PlaceholderPage({ title, message }: PlaceholderPageProps) {
  usePageTitle(title)

  return (
    <div className="page-placeholder">
      <h1 className="page-title">{title}</h1>
      <p className="page-message">{message}</p>
    </div>
  )
}
