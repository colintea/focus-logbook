import 'fake-indexeddb/auto'
import { IDBFactory } from 'fake-indexeddb'
import { renderToString } from 'react-dom/server'
import { StaticRouter } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { openLogbook } from '../storage/db.ts'
import type { RowEdits } from '../storage/rowEdits.ts'
import { useRowEditsSource } from '../storage/useRowEdits.ts'
import { SessionLogContext } from '../storage/useSessionLog.ts'
import { type Clock, openTab, type Tab, toronto } from '../testing/logHarness.ts'
import { ADDED_AT } from '../testing/presets.ts'
import { minutes, sessionOn } from '../testing/sessions.ts'
import { AZ_104 } from '../testing/tags.ts'
import { type TroubledStorage, troubledStorage } from '../testing/troubledStorage.ts'
import type { SessionRecord } from '../timer/session.ts'
import { TimerStoreContext } from '../timer/useTimer.ts'
import { HistoryPage } from './HistoryPage.tsx'

// History's list as it renders (slice R7b; spec 5; D-153, D-182, D-183), with
// a real session log on an in-memory database and without a DOM (D-69): what
// each state shows and what a screen reader gets from the markup. The numbers
// are the brief's checks. Which days there are and what loads next is tested
// in stats/sessionDays.test.ts. Presses, focus, scrolling, the next month and
// midnight are checked in a headless browser.

/** A Monday. */
const TODAY = '2026-12-21'

let storage: TroubledStorage
let open: Tab[] = []

beforeEach(() => {
  globalThis.indexedDB = new IDBFactory()
  // The start-up of each tab warns about what the test breaks.
  vi.spyOn(console, 'warn').mockImplementation(() => undefined)
})

afterEach(() => {
  open.forEach((tab) => tab.stop())
  open = []
  vi.restoreAllMocks()
})

/** A tab on a database with these sessions, whose reads can fail from the start. */
async function tabWith(sessions: readonly SessionRecord[], readsFail = false): Promise<Tab> {
  const logbook = await openLogbook({ now: () => ADDED_AT })
  await logbook.changeTags(() => ({ tag: AZ_104, step: null }))
  await logbook.saveSessions(sessions)
  logbook.close()
  const clock: Clock = { now: toronto(TODAY, '14:30') }
  storage = troubledStorage(clock)
  storage.trouble.readsFail = readsFail
  const tab = openTab({ clock, open: storage.open })
  open.push(tab)
  await tab.log.settled()
  return tab
}

/** What is typed and held in the rows of the app the page was last rendered in. */
let rows: RowEdits | null = null
function Rows({ take }: { readonly take: (edits: RowEdits) => void }): null {
  take(useRowEditsSource())
  return null
}
const take = (edits: RowEdits): void => {
  rows = edits
}

function render({ timer, log }: Tab): string {
  return renderToString(
    <StaticRouter location="/history">
      <TimerStoreContext value={timer}>
        <SessionLogContext value={log}>
          <Rows take={take} />
          <HistoryPage trouble={null} onAgain={() => undefined} />
        </SessionLogContext>
      </TimerStoreContext>
    </StaticRouter>,
  )
    .replaceAll('<!-- -->', '')
    .replaceAll('&#x27;', "'")
}

/** The list, from its element to the status region after it. */
const listOf = (html: string): string => /<div class="history-list".*?<\/div>(?=<p class="visually-hidden" role="status">)/s.exec(html)?.[0] ?? ''
/** Each day: its heading as the eye and as a screen reader gets it, and what its rows say. */
const daysOf = (html: string) =>
  [...html.matchAll(/<section class="history-day"><h2 [^>]*>(.*?)<\/h2>(.*?)<\/section>/g)].map(([, heading, list]) => ({
    seen: heading.replace(/<span class="visually-hidden">[^<]*<\/span>/g, '').replace(/<[^>]*>/g, ' ').trim().split(/\s{2,}/),
    heard: heading.replace(/<span [^>]*aria-hidden="true">[^<]*<\/span>/g, '').replace(/<[^>]*>/g, ''),
    rows: [...list.matchAll(/class="finished-hit"[^>]* aria-label="([^"]*)"/g)].map(([, label]) => label.split(',')[0]),
  }))

const SESSIONS: readonly SessionRecord[] = [
  sessionOn('2026-12-19', { taskName: 'Reply to emails', focusedSeconds: minutes(30) }),
  sessionOn('2026-12-21', { taskName: 'Write', tagId: AZ_104.id, start: '2026-12-21T15:00:00.000Z' }),
  sessionOn('2026-12-21', { taskName: 'Read', note: 'Page 12', start: '2026-12-21T16:00:00.000Z' }),
  sessionOn('2025-12-31', { taskName: 'A year ago', focusedSeconds: minutes(75) }),
]

describe("History's list", () => {
  it("V1: is under the year's line, with every session of the first month by day", async () => {
    const html = render(await tabWith(SESSIONS))
    expect(html).toMatch(/<p class="history-year">(?:(?!<\/p>).)*<\/p><\/section><\/div><div class="history-list"/)
    expect(daysOf(html).map(({ rows }) => rows)).toEqual([['Read', 'Write'], ['Reply to emails']])
  })

  it('V2: each day is a section with an h2, its name and its total, heard as "Saturday, December 19, 30 minutes", then a list', async () => {
    const list = listOf(render(await tabWith(SESSIONS)))
    expect(daysOf(list).map(({ seen, heard }) => [seen, heard])).toEqual([
      [['Today', '50m'], 'Today, 50 minutes'],
      [['Saturday, December 19', '30m'], 'Saturday, December 19, 30 minutes'],
    ])
    expect(list.match(/<\/h2><ul class="finished-list" data-hours="true"><li /g)).toHaveLength(2)
    // The day's name is enough: thirty regions would only be in the way.
    expect(list).not.toMatch(/<section[^>]*aria-/)
  })

  it('D4: the whole list has the wider column when any session was an hour or more, also one that hasn’t loaded', async () => {
    const [, ...others] = SESSIONS
    expect(listOf(render(await tabWith(SESSIONS)))).not.toContain('A year ago')
    globalThis.indexedDB = new IDBFactory()
    const short = listOf(render(await tabWith(others.filter(({ focusedSeconds }) => focusedSeconds < 3600))))
    expect(short).toContain('data-hours="false"')
    expect(short).not.toContain('data-hours="true"')
  })

  it('V1: there is none before the first session ever, and while the sessions are loading or can’t be read', async () => {
    const empty = await tabWith([])
    expect(daysOf(render(empty))).toEqual([])
    expect(render(empty)).toContain('<div class="history-list" data-fades="false"></div>')
    globalThis.indexedDB = new IDBFactory()
    const unread = await tabWith(SESSIONS, true)
    expect(unread.log.getSnapshot().sessions).toBeNull()
    expect(daysOf(render(unread))).toEqual([])
    storage.trouble.readsFail = false
    unread.log.tryAgain()
    await unread.log.settled()
    expect(daysOf(render(unread))).toHaveLength(2)
    const loading = openTab({ clock: { now: toronto(TODAY, '14:30') }, open: storage.open })
    open.push(loading)
    expect(daysOf(render(loading))).toEqual([])
  })

  it('D5, V1: the row you are typing in stays with its day, without a total, also when it was the only session ever', async () => {
    const [only] = SESSIONS
    const tab = await tabWith([only])
    render(tab)
    rows?.hold(only.id)
    // Deleted in another tab, say.
    await tab.log.changeSession(only.id, { deleted: true })
    const [day, ...others] = daysOf(render(tab))
    expect(others).toEqual([])
    expect(day).toEqual({ seen: ['Saturday, December 19'], heard: 'Saturday, December 19', rows: ['Reply to emails'] })
    rows?.hold(null)
    expect(daysOf(render(tab))).toEqual([])
  })

  it('V5, V7, V8: nothing drops in, fades in by itself or goes quiet when the page opens', async () => {
    const html = render(await tabWith(SESSIONS))
    expect(html).toContain('<div class="history-list" data-fades="false">')
    expect(html).not.toMatch(/data-joined="true"|data-open="true"|data-quiet/)
  })

  it('O2, O4: a closed row is one button that says all of it, with nothing under it, and has no tooltip', async () => {
    const list = listOf(render(await tabWith(SESSIONS)))
    expect(list.match(/<button|<textarea|<input|<a\b|tabindex/gi)).toEqual(['<button', '<button', '<button'])
    expect(list).not.toMatch(/finished-paper|tooltip|title=/)
  })
})

describe('names and notes are your own', () => {
  it('shows <b> and <script> in a name as they were typed', async () => {
    const list = listOf(render(await tabWith([sessionOn(TODAY, { taskName: '<b>zebra</b><script>zebra()</script>', note: '<i>note</i>' })])))
    expect(list).toContain('<span class="finished-name">&lt;b&gt;zebra&lt;/b&gt;&lt;script&gt;zebra()&lt;/script&gt;</span>')
    expect(list).not.toMatch(/<b>|<script|<i>/)
  })

  it('they never reach the console, also when a change fails or a session is damaged', async () => {
    const said = (['warn', 'error', 'info', 'log', 'debug'] as const).map((method) => vi.spyOn(console, method).mockImplementation(() => undefined))
    const record = sessionOn('2026-12-19', { taskName: 'zebra-name', note: 'zebra-note' })
    const damaged = { ...sessionOn('2026-12-18', { taskName: 'zebra-damaged', note: 'zebra-note' }), focusedSeconds: 1 }
    const tab = await tabWith([record, damaged])
    expect(render(tab)).toContain('zebra-name')
    storage.trouble.savesFail = true
    rows?.hold(record.id)
    rows?.typeName(record.id, 'zebra-renamed')
    rows?.finishName(record.id)
    rows?.writeNote(record.id, 'zebra-note and more')
    rows?.leaveNote(record.id)
    await tab.log.settled()
    expect(await rows?.remove(record.id)).toBe(false)
    expect(render(tab)).toContain('zebra-renamed')
    storage.trouble.savesFail = false
    expect(await rows?.remove(record.id)).toBe(true)
    render(tab)
    expect(await rows?.undoDelete()).toBe(record.id)
    render(tab)
    expect(said.flatMap((spy) => spy.mock.calls.flat().map(String)).filter((line) => line.includes('zebra'))).toEqual([])
  })
})
