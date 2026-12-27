import { useMemo, useState } from 'react'
import type { SessionLogSnapshot } from '../storage/sessionLog.ts'
import { deviceTimeZone } from '../timer/device.ts'
import type { ShownPage } from './pages.ts'
import { isTucked, type TuckedAway } from './sidebarView.ts'
import { MORE_CLOSED, moreOnPage, NONE_TUCKED, tuckedTags } from './tuckedTags.ts'

export interface SidebarTags {
  readonly away: TuckedAway
  /** The tags under "Show 8 more" show. */
  readonly moreOpen: boolean
  readonly onMore: () => void
}

/**
 * Which tags the sidebar tucks away, and whether they show (tuckedTags.ts).
 * Worked out after a read, a change of a tag or a new date, and not each
 * second (D-186): `today` is the device's date, and `onCard` the tag on the
 * card, in the tab with the timer.
 */
export function useSidebarTags({ sessions, tags }: Pick<SessionLogSnapshot, 'sessions' | 'tags'>, today: string, onCard: string | null, page: ShownPage): SidebarTags {
  const [last, setLast] = useState<{ readonly from: readonly unknown[]; readonly tucked: ReadonlySet<string> }>({ from: [], tucked: NONE_TUCKED })
  let { tucked } = last
  const from = [sessions, tags, today]
  if (from.some((part, index) => part !== last.from[index])) {
    // Follows them during the render, as React advises for state that follows props.
    tucked = tuckedTags(tucked, { sessions, tags, today, timeZone: deviceTimeZone() })
    setLast({ from, tucked })
  }
  // The same object until something in it changes: the tag lists on the page follow it too (tagsHere.ts).
  const away = useMemo<TuckedAway>(() => ({ tucked, onCard }), [tucked, onCard])

  const [lastMore, setMore] = useState(MORE_CLOSED)
  const more = moreOnPage(lastMore, page.kind === 'tag' && isTucked(page.tagId, away) ? page.tagId : null)
  if (more !== lastMore) {
    setMore(more)
  }
  return { away, moreOpen: more.open, onMore: () => setMore((now) => ({ ...now, open: !now.open })) }
}
