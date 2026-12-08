import { Link } from 'react-router'
import { usePageTitle } from './usePageTitle.ts'

/** Shown for any path that isn't a page (D-54). */
export function NotFoundPage() {
  usePageTitle('Page not found')

  return (
    <div className="page-placeholder">
      <h1 className="page-title">Page not found</h1>
      <p className="page-message">
        <Link to="/">Back to the timer</Link>
      </p>
    </div>
  )
}
