import 'fake-indexeddb/auto'
import { IDBFactory } from 'fake-indexeddb'
import { renderToString } from 'react-dom/server'
import { beforeEach, describe, expect, it } from 'vitest'
import { TagsHereContext } from '../shell/tagsHere.ts'
import { NONE_TUCKED } from '../shell/tuckedTags.ts'
import { finishedRow } from '../stats/finished.ts'
import { openLogbook } from '../storage/db.ts'
import { SessionLogContext } from '../storage/useSessionLog.ts'
import { sessionOn, toronto } from '../testing/logHarness.ts'
import { ADDED_AT } from '../testing/presets.ts'
import { type RowTab, RowTabs } from '../testing/rowTabs.ts'
import { AZ_104, READING_DELETED, tagRecord, WRITING } from '../testing/tags.ts'
import type { SessionRecord } from '../timer/session.ts'
import type { Tag } from '../timer/tags.ts'
import { TimerStoreContext } from '../timer/useTimer.ts'
import { FinishedRow } from './FinishedRow.tsx'

// Handoff 4.5 and 4.7 (D-186): what the tag in a finished session's open row
// says, from a server render over a real session log. Its list is in
// TagPicker.test.tsx, what a pick does in storage/rowTags.test.ts, and presses,
// keys and focus are checked in a headless browser. The numbers are slice R8b's
// checks.

const TODAY = '2026-12-10'
const BOLD = tagRecord(9, '<b>Bold</b>')
const of = (tag: Tag | null): SessionRecord => ({ ...sessionOn(crypto.randomUUID(), TODAY), taskName: 'Write', tagId: tag?.id ?? null })

let tabs: RowTabs

beforeEach(() => {
  globalThis.indexedDB = new IDBFactory()
  tabs = new RowTabs({ now: toronto(TODAY, '13:00') })
})

async function tabWith(session: SessionRecord): Promise<RowTab> {
  const storage = await openLogbook({ now: () => ADDED_AT })
  for (const tag of [AZ_104, WRITING, READING_DELETED, BOLD]) {
    await storage.changeTags(() => ({ tag, step: null }))
  }
  await storage.saveSessions([session])
  storage.close()
  return tabs.open()
}

/** The session's row as a list draws it. `says`: whether the list gives the row its tag, which a tag's page doesn't. */
function render({ tab }: RowTab, session: SessionRecord, { open = true, says = true, pageTag = null as string | null } = {}): string {
  const { tags, lastReadTags } = tab.log.getSnapshot()
  const nothing = (): void => undefined
  return renderToString(
    <TimerStoreContext value={tab.timer}>
      <SessionLogContext value={tab.log}>
        <TagsHereContext value={{ away: { tucked: NONE_TUCKED, onCard: null }, pageTag }}>
          <FinishedRow
            row={finishedRow(session, says ? { tags, lastReadTags, locale: 'en-CA' } : { tags: [], lastReadTags: [], locale: 'en-CA' })}
            typed={undefined}
            open={open}
            joined={false}
            card={{ hasTimer: true, taskName: '', view: tab.timer.getSnapshot().view }}
            onToggle={nothing}
            onBackToRow={nothing}
            onDelete={nothing}
            onAgain={nothing}
            onDropped={nothing}
          />
        </TagsHereContext>
      </SessionLogContext>
    </TimerStoreContext>,
  )
}

/** The tag in the row: what it says, or null for the symbol alone, what it is called, and whether it has the color of one. */
function tagIn(html: string): readonly [text: string | null, name: string, chosen: string] | null {
  const [, chosen, name, inside] = /<button type="button" class="row-tag(?: has-tooltip)?" data-chosen="(\w+)" aria-label="([^"]*)"[^>]*>(.*?)<\/button>/.exec(html) ?? []
  return inside === undefined ? null : [/<span class="row-tag-text">([^<]*)</.exec(inside)?.[1] ?? null, name, chosen]
}

describe('the tag in an open row (R1)', () => {
  it('its name, or the symbol called "Add a tag" (D-194); one that was deleted counts as none', async () => {
    const tagged = of(WRITING)
    expect(tagIn(render(await tabWith(tagged), tagged))).toEqual(['Writing', 'Tag: Writing. Change tag', 'true'])
    const [none, gone] = [of(null), of(READING_DELETED)]
    expect(tagIn(render(await tabWith(none), none))).toEqual([null, 'Add a tag', 'false'])
    expect(tagIn(render(await tabWith(gone), gone))).toEqual([null, 'Add a tag', 'false'])
  })

  it('on a tag’s page too, where the list doesn’t tell the row its tag, and closed rows don’t say it', async () => {
    const session = of(WRITING)
    const one = await tabWith(session)
    const onPage = { says: false, pageTag: WRITING.id }
    expect(tagIn(render(one, session, onPage))).toEqual(['Writing', 'Tag: Writing. Change tag', 'true'])
    const closed = render(one, session, { ...onPage, open: false })
    expect(tagIn(closed)).toBeNull()
    expect(closed).not.toContain('Writing')
  })

  it('follows a pick, and a pick in another tab', async () => {
    const session = of(WRITING)
    const one = await tabWith(session)
    const other = await tabs.open()
    await one.rows.setTag(session.id, AZ_104.id, null)
    await tabs.settle()
    for (const tab of [one, other]) {
      expect(tagIn(render(tab, session))?.[0]).toBe('AZ-104 study')
    }
  })

  it('while the tags can’t be read, the name last read (D-106)', async () => {
    const session = of(WRITING)
    const one = await tabWith(session)
    const other = await tabs.open()
    // Another tab adds a tag, and this one can't read them again. Had it never read them, it would say "Tag" (stats/finished.test.ts).
    one.storage.trouble.readsFail = true
    await other.tags.add('Violin')
    await tabs.settle()
    expect(one.tab.log.getSnapshot().tags).toBeNull()
    expect(tagIn(render(one, session))).toEqual(['Writing', 'Tag: Writing. Change tag', 'true'])
  })

  it('while the tags can’t be read, "Tag" for one whose name was never read, and the symbol without one (D-194, E2)', async () => {
    for (const [session, shown] of [
      [of(WRITING), ['Tag', 'Tag: Tag. Change tag', 'true']],
      [of(null), [null, 'Add a tag', 'false']],
    ] as const) {
      const one = await tabWith(session)
      const snapshot = { ...one.tab.log.getSnapshot(), tags: null, lastReadTags: null }
      const unread = { ...one, tab: { ...one.tab, log: { ...one.tab.log, getSnapshot: () => snapshot } } }
      expect(tagIn(render(unread as RowTab, session))).toEqual(shown)
    }
  })

  it('shows <b> in a tag’s name as it was typed', async () => {
    const session = of(BOLD)
    const one = await tabWith(session)
    for (const open of [true, false]) {
      const html = render(one, session, { open })
      expect(html).toContain('&lt;b&gt;Bold&lt;/b&gt;')
      expect(html).not.toContain('<b>')
    }
  })
})

describe('a closed row (R11)', () => {
  it('is what it was: its tag as quiet text, and one button', async () => {
    const session = of(WRITING)
    const html = render(await tabWith(session), session, { open: false })
    expect(html).toContain('<span class="finished-meta"><span class="finished-tag">Writing</span></span>')
    expect(html.match(/<button/g)).toHaveLength(1)
    expect(html).not.toMatch(/tooltip|tag-picker|row-tag/)
  })
})
