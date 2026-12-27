import 'fake-indexeddb/auto'
import { IDBFactory } from 'fake-indexeddb'
import type { ReactNode } from 'react'
import { renderToString } from 'react-dom/server'
import { StaticRouter } from 'react-router'
import { beforeEach, describe, expect, it } from 'vitest'
import { AlertsContext } from '../alerts/useAlerts.ts'
import { openLogbook } from '../storage/db.ts'
import type { RowEdits } from '../storage/rowEdits.ts'
import { useRowEditsSource } from '../storage/useRowEdits.ts'
import { SessionLogContext } from '../storage/useSessionLog.ts'
import { FakeNotifier, FakePlayer } from '../testing/alerts.ts'
import { sessionOn, toronto } from '../testing/logHarness.ts'
import { ADDED_AT } from '../testing/presets.ts'
import { type RowTab, RowTabs } from '../testing/rowTabs.ts'
import { AZ_104, WRITING } from '../testing/tags.ts'
import { TimerStoreContext } from '../timer/useTimer.ts'
import { PATHS } from './pages.ts'
import { Shell } from './Shell.tsx'

// D-186, slice R8b's check R10: a pick in a finished session is read out from a
// region that is in the page before the list opens and after it closes, on every
// page with rows, and in a tab without the timer. What it says and when it says
// nothing is in storage/rowTags.test.ts.

const TODAY = '2026-12-10'
const SESSION = { ...sessionOn('6a9d2f4e-6a1c-4c3e-9f57-2d8e1a7b3c41', TODAY), taskName: 'Write', tagId: WRITING.id }
const PAGES = ['/', '/history', PATHS.tag(WRITING.id)]

let tabs: RowTabs

beforeEach(async () => {
  globalThis.indexedDB = new IDBFactory()
  const storage = await openLogbook({ now: () => ADDED_AT })
  for (const tag of [AZ_104, WRITING]) {
    await storage.changeTags(() => ({ tag, step: null }))
  }
  await storage.saveSessions([SESSION])
  storage.close()
  tabs = new RowTabs({ now: toronto(TODAY, '13:00') })
})

const inTab = ({ tab }: RowTab, content: ReactNode, path = '/'): string =>
  renderToString(
    <StaticRouter location={path}>
      <TimerStoreContext value={tab.timer}>
        <SessionLogContext value={tab.log}>
          <AlertsContext value={{ player: new FakePlayer(), notifier: new FakeNotifier('default') }}>{content}</AlertsContext>
        </SessionLogContext>
      </TimerStoreContext>
    </StaticRouter>,
  )

/** What the rows on this tab's pages use to save, as the app makes it. */
function rowsOf(one: RowTab): RowEdits {
  let found: RowEdits | null = null
  function Find(): null {
    found = useRowEditsSource()
    return null
  }
  inTab(one, <Find />)
  return found as unknown as RowEdits
}

/** The status regions around the page, all but the page's own. */
const regions = (one: RowTab, path: string): string[] => [...inTab(one, <Shell />, path).replace(/<main.*<\/main>/s, '').matchAll(/<p class="visually-hidden" role="status">([^<]*)<\/p>/g)].map(([, words]) => words)

describe('a pick in a finished session is read out (R10)', () => {
  it('on Today, in History and on a tag’s page, from a region that was there before', async () => {
    const one = await tabs.open()
    const before = PAGES.map((path) => regions(one, path))
    for (const [index, path] of PAGES.entries()) {
      expect(before[index].filter((words) => words !== ''), path).toEqual([])
    }
    await rowsOf(one).setTag(SESSION.id, AZ_104.id, null)
    for (const [index, path] of PAGES.entries()) {
      const now = regions(one, path)
      expect(now).toHaveLength(before[index].length)
      expect(now.filter((words) => words !== '')).toEqual(['AZ-104 study chosen'])
    }
  })

  it('in a tab without the timer too, whose own region doesn’t speak', async () => {
    await tabs.open()
    const waits = await tabs.open()
    expect(waits.tab.timer.getSnapshot().loaded).toBe(false)
    const before = PAGES.map((path) => regions(waits, path))
    await rowsOf(waits).setTag(SESSION.id, null, null)
    for (const [index, path] of PAGES.entries()) {
      // The line about the other tab was there already.
      expect(regions(waits, path).filter((words, at) => words !== before[index][at])).toEqual(['No tag chosen'])
    }
  })
})
