import { Link } from 'react-router'
import { PageHeader } from '../components/PageHeader.tsx'
import { PAGE_WORDS, PATHS } from '../shell/pages.ts'

/** Shown for any address that isn't a page, a deleted tag's included (handoff 4.17). */
export function NothingHerePage() {
  return (
    <>
      <PageHeader title={PAGE_WORDS.nothingHere} />
      <p className="page-say">{PAGE_WORDS.nothingHereLine}</p>
      <Link to={PATHS.today} className="page-link">
        {PAGE_WORDS.goToToday}
      </Link>
    </>
  )
}
