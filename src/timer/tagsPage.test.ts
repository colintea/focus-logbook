import { describe, expect, it } from 'vitest'
import { ONLY_POMODORO } from '../testing/presets.ts'
import { heard } from '../testing/statusRegion.ts'
import { AZ_104, tagRecord, WRITING } from '../testing/tags.ts'
import { savedSessionTag, toSavedTimer } from './savedTimer.ts'
import { MAX_TAGS, type Tag, TAG_WORDS, tagsInUse } from './tags.ts'
import {
  focusAfterRemoval,
  runTagsPageCommand,
  type Spoken,
  TAGS_PAGE_AT_REST,
  TAGS_PAGE_WORDS,
  type TagsPage,
  type TagsPageCommand,
  type TagsPageContext,
  type TagsPageEvent,
  type TagsPageStep,
  tagCount,
  tagsPageContext,
  tagsPageLoading,
  tagsPageStep,
  tagsPageView,
  type TimerSession,
  timerSessionOf,
} from './tagsPage.ts'
import { sessionTag } from './timer.ts'
import { createTimerStore, type TimerStore } from './timerStore.ts'

// Spec 14, "Tags page" (D-102, D-103, D-105, D-106, D-109, D-110): every
// message and its field, the 30-tag view, one row at a time, the
// current-session sentence in each case, focus after every action, what is
// read out (a repeated failure included), the read-only view, and an edit
// closed by another tab. The page renders what these return; real keys,
// focus and two real tabs are checked in a headless browser, and these rules
// on a real session log in src/storage/tagsPage.test.ts.

const PORTFOLIO = tagRecord(4, 'Portfolio app')
const SC_300 = tagRecord(5, 'SC-300 study')
/** As the session log keeps them: in use, A–Z (AZ-104 study, Portfolio app, SC-300 study, Writing). */
const TAGS: readonly Tag[] = tagsInUse([WRITING, SC_300, AZ_104, PORTFOLIO], 'en')

/** 30 tags in use, A–Z: tag 01 to tag 30. */
const THIRTY: readonly Tag[] = tagsInUse(
  Array.from({ length: MAX_TAGS }, (_, index) => tagRecord(index + 10, `tag ${String(index + 1).padStart(2, '0')}`)),
  'en',
)

const NOT_HERE: TimerSession = { here: false }
const HERE_NO_SESSION: TimerSession = { here: true, tagId: null }

function context(more: Partial<TagsPageContext> = {}): TagsPageContext {
  return { tags: TAGS, lastRead: TAGS, loading: false, timer: HERE_NO_SESSION, ...more }
}

/** A Tags page driven through events, as the page drives it; each event may come with the context as it is by then. */
class Page {
  page: TagsPage = TAGS_PAGE_AT_REST
  last: TagsPageStep = { page: TAGS_PAGE_AT_REST, command: null, focus: null, onlyIfFocusIn: null }
  /** Every announcement, in order, as the status region is given them. */
  readonly spoken: Spoken[] = []
  on: TagsPageContext

  constructor(on: TagsPageContext = context()) {
    this.on = on
  }

  send(event: TagsPageEvent, on: TagsPageContext = this.on): TagsPageStep {
    this.on = on
    this.last = tagsPageStep(this.page, event, on)
    if (this.last.page.spoken.count !== this.page.spoken.count) {
      this.spoken.push(this.last.page.spoken)
    }
    this.page = this.last.page
    return this.last
  }

  view() {
    return tagsPageView(this.page, this.on)
  }

  /** Each row as "name" (plain), "✎ name" (renaming) or "? name" (confirming), plus a "+" for the current-session sentence. */
  rows(): string[] {
    return this.view().rows.map((row) => {
      if (row.kind === 'renaming') {
        return `✎ ${row.name}`
      }
      if (row.kind === 'confirming') {
        return `? ${row.name}${row.sentences.includes(TAGS_PAGE_WORDS.currentSession) ? ' +' : ''}`
      }
      return row.name
    })
  }

  command(): TagsPageCommand | null {
    return this.last.command
  }
}

const applied = (tag: Tag) => ({ type: 'applied', tag }) as const
const FAILED = { type: 'failed' } as const

describe('the words (spec 6.6, D-110)', () => {
  it('counts "6 of 30 tags", names each button for its tag and asks the D-102 question', () => {
    expect(tagCount(6)).toBe('6 of 30 tags')
    const page = new Page()
    expect(page.view()).toMatchObject({
      count: '4 of 30 tags',
      rows: [{ kind: 'plain', name: 'AZ-104 study', renameName: 'Rename AZ-104 study', deleteName: 'Delete AZ-104 study', actions: true }, {}, {}, {}],
    })
    page.send({ type: 'ask_delete', tagId: AZ_104.id })
    expect(page.view().rows[0]).toMatchObject({ kind: 'confirming', question: 'Delete AZ-104 study?', sentences: ['Past sessions will show no tag.'] })
    expect(TAGS_PAGE_WORDS).toMatchObject({
      rename: 'Rename',
      delete: 'Delete',
      empty: 'No tags yet. Add one here, or from the tag pill below the timer.',
      unreadable: "Tags can't be changed in this tab right now.",
      currentSession: 'The current session will be saved without a tag.',
    })
  })

  it('with no tags yet, shows the one line about tags, the field, and "0 of 30 tags"', () => {
    expect(new Page(context({ tags: [], lastRead: [] })).view()).toMatchObject({ empty: true, count: '0 of 30 tags', rows: [], newTag: { greyed: false } })
    expect(new Page().view().empty).toBe(false)
  })

  it('shows nothing but the title while the database opens or the first read is under way, never the unreadable message', () => {
    expect(tagsPageLoading({ status: 'opening', tags: null, tagsPending: true })).toBe(true)
    expect(tagsPageLoading({ status: 'ready', tags: null, tagsPending: true })).toBe(true)
    expect(tagsPageLoading({ status: 'ready', tags: null, tagsPending: false })).toBe(false)
    expect(tagsPageLoading({ status: 'stepped_aside', tags: null, tagsPending: false })).toBe(false)
    expect(tagsPageLoading({ status: 'upgrade_blocked', tags: null, tagsPending: true })).toBe(false)
    expect(tagsPageLoading({ status: 'ready', tags: [], tagsPending: false })).toBe(false)
    expect(new Page(context({ tags: null, lastRead: null, loading: true })).view()).toMatchObject({ loading: true, readOnly: false, newTag: null, rows: [], count: null })
  })
})

describe('each message and its field (D-102, D-105)', () => {
  it('Add with an empty name, 25 characters or a name taken in another letter case: the message under the New tag field, read out, nothing sent, focus in the field', () => {
    const page = new Page()
    for (const [text, message] of [
      ['   ', 'Enter a name'],
      ['x'.repeat(25), 'At most 24 characters'],
      ['writing', 'You already have a tag with this name'],
    ] as const) {
      page.send({ type: 'new_text', text })
      page.send({ type: 'add' })
      expect(page.command()).toBeNull()
      expect(page.last.focus).toEqual({ to: 'new_field' })
      expect(page.view().newTag).toEqual({ text, greyed: false, message })
      expect(page.page.spoken.text).toBe(message)
    }
    // 24 characters, spaces at the ends removed, is fine.
    page.send({ type: 'new_text', text: ` ${'x'.repeat(24)} ` })
    page.send({ type: 'add' })
    expect(page.command()).toEqual({ type: 'add', name: ` ${'x'.repeat(24)} ` })
  })

  it('a message goes away at the next edit, and at the next try', () => {
    const page = new Page()
    page.send({ type: 'add' })
    expect(page.view().newTag?.message).toBe('Enter a name')
    page.send({ type: 'new_text', text: 'S' })
    expect(page.view().newTag?.message).toBeNull()

    page.send({ type: 'new_text', text: 'Spanish' })
    page.send({ type: 'add' })
    page.send({ type: 'added', name: 'Spanish', result: FAILED })
    expect(page.view().newTag?.message).toBe(TAG_WORDS.saveFailed)
    page.send({ type: 'add' })
    expect(page.view().newTag?.message).toBeNull()
    expect(page.command()).toEqual({ type: 'add', name: 'Spanish' })
  })

  it('a save that fails: "Couldn’t save the tag. Try again." under the field, what was typed stays, read out, focus in the field', () => {
    const page = new Page()
    page.send({ type: 'new_text', text: 'Spanish' })
    page.send({ type: 'add' })
    page.send({ type: 'added', name: 'Spanish', result: FAILED })
    expect(page.view().newTag).toEqual({ text: 'Spanish', greyed: false, message: "Couldn't save the tag. Try again." })
    expect(page.last.focus).toEqual({ to: 'new_field' })
    expect(heard(page.spoken)).toEqual(["Couldn't save the tag. Try again."])
  })

  it('a refusal decided in the database shows under the field too', () => {
    const page = new Page()
    page.send({ type: 'new_text', text: 'French' })
    page.send({ type: 'add' })
    page.send({ type: 'added', name: 'French', result: { type: 'refused', message: TAG_WORDS.nameTaken } })
    expect(page.view().newTag).toEqual({ text: 'French', greyed: false, message: TAG_WORDS.nameTaken })
  })

  it('rename to an empty name, 25 characters or another tag’s name: the message under the rename field, read out, nothing sent, focus in the field', () => {
    const page = new Page()
    page.send({ type: 'rename', tagId: WRITING.id })
    for (const [text, message] of [
      ['', 'Enter a name'],
      ['W'.repeat(25), 'At most 24 characters'],
      ['az-104 STUDY', 'You already have a tag with this name'],
    ] as const) {
      page.send({ type: 'rename_text', text })
      page.send({ type: 'save' })
      expect(page.command()).toBeNull()
      expect(page.last.focus).toEqual({ to: 'rename_field' })
      expect(page.view().rows[3]).toMatchObject({ kind: 'renaming', text, message })
      expect(page.page.spoken.text).toBe(message)
    }
    page.send({ type: 'rename_text', text: 'W'.repeat(24) })
    expect(page.view().rows[3]).toMatchObject({ message: null })
    page.send({ type: 'save' })
    expect(page.command()).toEqual({ type: 'rename', edit: 1, tagId: WRITING.id, name: 'W'.repeat(24) })
  })

  it('a rename or a delete that fails says so in its own row, read out', () => {
    const page = new Page()
    page.send({ type: 'rename', tagId: WRITING.id })
    page.send({ type: 'rename_text', text: 'Essays' })
    page.send({ type: 'save' })
    page.send({ type: 'renamed', edit: 1, result: FAILED })
    expect(page.view().rows[3]).toMatchObject({ kind: 'renaming', text: 'Essays', message: TAG_WORDS.saveFailed })
    expect(page.last.focus).toEqual({ to: 'rename_field' })

    page.send({ type: 'ask_delete', tagId: SC_300.id })
    page.send({ type: 'confirm_delete' })
    page.send({ type: 'deleted', edit: 2, result: FAILED })
    expect(page.rows()).toEqual(['AZ-104 study', 'Portfolio app', '? SC-300 study', 'Writing'])
    expect(page.view().rows[2]).toMatchObject({ message: TAG_WORDS.saveFailed })
    // Focus stays on Delete, which is still there.
    expect(page.last.focus).toBeNull()
    expect(heard(page.spoken)).toEqual([TAG_WORDS.saveFailed, TAG_WORDS.saveFailed])
  })
})

describe('a failure repeated on retry is read out again (D-109)', () => {
  it('two failed adds in a row: the same words, read out twice', () => {
    const page = new Page()
    page.send({ type: 'new_text', text: 'Spanish' })
    for (let attempt = 0; attempt < 2; attempt++) {
      page.send({ type: 'add' })
      page.send({ type: 'added', name: 'Spanish', result: FAILED })
    }
    expect(page.spoken).toEqual([
      { text: TAG_WORDS.saveFailed, count: 1 },
      { text: TAG_WORDS.saveFailed, count: 2 },
    ])
    expect(heard(page.spoken)).toEqual([TAG_WORDS.saveFailed, TAG_WORDS.saveFailed])
  })

  it('two failed deletes in a row: read out twice', () => {
    const page = new Page()
    page.send({ type: 'ask_delete', tagId: WRITING.id })
    for (let attempt = 0; attempt < 2; attempt++) {
      page.send({ type: 'confirm_delete' })
      page.send({ type: 'deleted', edit: 1, result: FAILED })
    }
    expect(heard(page.spoken)).toEqual([TAG_WORDS.saveFailed, TAG_WORDS.saveFailed])
  })

  it('Add pressed twice on an empty name: "Enter a name", read out twice', () => {
    const page = new Page()
    page.send({ type: 'add' })
    page.send({ type: 'add' })
    expect(heard(page.spoken)).toEqual(['Enter a name', 'Enter a name'])
  })
})

describe('the 30-tag view (D-102)', () => {
  const at30 = () => new Page(context({ tags: THIRTY, lastRead: THIRTY }))

  it('greys out the field and Add with "You can have up to 30 tags." under it before anyone types', () => {
    expect(at30().view()).toMatchObject({ count: '30 of 30 tags', newTag: { text: '', greyed: true, message: 'You can have up to 30 tags.' } })
  })

  it('Add does nothing: no command, no message read out, focus left where it is', () => {
    const page = at30()
    page.send({ type: 'new_text', text: 'Spanish' })
    page.send({ type: 'add' })
    expect(page.last).toMatchObject({ command: null, focus: null })
    expect(page.spoken).toEqual([])
  })

  it('renaming and deleting still work', () => {
    const page = at30()
    page.send({ type: 'rename', tagId: THIRTY[0].id })
    page.send({ type: 'rename_text', text: 'Renamed' })
    page.send({ type: 'save' })
    expect(page.command()).toMatchObject({ type: 'rename', tagId: THIRTY[0].id, name: 'Renamed' })
    page.send({ type: 'ask_delete', tagId: THIRTY[1].id })
    page.send({ type: 'confirm_delete' })
    expect(page.command()).toMatchObject({ type: 'delete', tagId: THIRTY[1].id })
  })

  it('with 29 left after a delete, the field is usable again and keeps what was typed', () => {
    const page = at30()
    page.send({ type: 'new_text', text: 'Spanish' })
    page.on = context({ tags: THIRTY.slice(1), lastRead: THIRTY.slice(1) })
    expect(page.view().newTag).toEqual({ text: 'Spanish', greyed: false, message: null })
    page.send({ type: 'add' })
    expect(page.command()).toEqual({ type: 'add', name: 'Spanish' })
  })
})

describe('adding, renaming and deleting: focus and read-outs (spec 6.6, D-110)', () => {
  it('Add: "Spanish added" is read out, the field empties and focus stays in it, ready for another', () => {
    const page = new Page()
    page.send({ type: 'new_text', text: ' Spanish ' })
    page.send({ type: 'add' })
    // A second Add while the first is saving sends nothing.
    page.send({ type: 'add' })
    expect(page.command()).toBeNull()
    const spanish = tagRecord(9, 'Spanish')
    page.send({ type: 'added', name: ' Spanish ', result: applied(spanish) }, context({ tags: tagsInUse([...TAGS, spanish], 'en') }))
    expect(page.view().newTag).toEqual({ text: '', greyed: false, message: null })
    expect(page.last.focus).toEqual({ to: 'new_field' })
    expect(heard(page.spoken)).toEqual(['Spanish added'])
  })

  it('the pencil opens the row as a field holding the name, focus in it; Save reads out "Renamed to …" and returns focus to the pencil', () => {
    const page = new Page()
    page.send({ type: 'rename', tagId: AZ_104.id })
    expect(page.last.focus).toEqual({ to: 'rename_field' })
    expect(page.view().rows[0]).toEqual({ kind: 'renaming', tagId: AZ_104.id, name: 'AZ-104 study', fieldName: 'Rename AZ-104 study', text: 'AZ-104 study', message: null })
    page.send({ type: 'rename_text', text: 'AZ-104 exam' })
    page.send({ type: 'save' })
    expect(page.command()).toEqual({ type: 'rename', edit: 1, tagId: AZ_104.id, name: 'AZ-104 exam' })
    const renamed = { ...AZ_104, name: 'AZ-104 exam' }
    page.send({ type: 'renamed', edit: 1, result: applied(renamed) }, context({ tags: tagsInUse([renamed, WRITING, SC_300, PORTFOLIO], 'en') }))
    expect(page.rows()).toEqual(['AZ-104 exam', 'Portfolio app', 'SC-300 study', 'Writing'])
    expect(page.last.focus).toEqual({ to: 'pencil', tagId: AZ_104.id })
    expect(heard(page.spoken)).toEqual(['Renamed to AZ-104 exam'])
  })

  it('renames a tag to another letter case of its own name (D-110)', () => {
    const lower = tagRecord(1, 'az-104 study')
    const page = new Page(context({ tags: tagsInUse([lower, WRITING], 'en') }))
    page.send({ type: 'rename', tagId: lower.id })
    page.send({ type: 'rename_text', text: 'AZ-104 Study' })
    page.send({ type: 'save' })
    expect(page.command()).toEqual({ type: 'rename', edit: 1, tagId: lower.id, name: 'AZ-104 Study' })
    expect(page.view().rows[0]).toMatchObject({ message: null })
    expect(page.spoken).toEqual([])
  })

  it('Save with the name unchanged (spaces at the ends aside) closes like Cancel: nothing sent, focus on the pencil', () => {
    const page = new Page()
    page.send({ type: 'rename', tagId: WRITING.id })
    page.send({ type: 'rename_text', text: ' Writing ' })
    page.send({ type: 'save' })
    expect(page.last).toMatchObject({ command: null, focus: { to: 'pencil', tagId: WRITING.id } })
    expect(page.rows()).toEqual(['AZ-104 study', 'Portfolio app', 'SC-300 study', 'Writing'])
  })

  it('Cancel and Esc close the field with no change and return focus to the row’s pencil', () => {
    const page = new Page()
    for (const event of [{ type: 'cancel' }, { type: 'escape' }] as const) {
      page.send({ type: 'rename', tagId: SC_300.id })
      page.send({ type: 'rename_text', text: 'Something else' })
      page.send(event)
      expect(page.last).toMatchObject({ command: null, focus: { to: 'pencil', tagId: SC_300.id } })
      expect(page.rows()).toEqual(['AZ-104 study', 'Portfolio app', 'SC-300 study', 'Writing'])
    }
  })

  it('the bin asks first with Keep focused; Keep and Esc return focus to the row’s bin and change nothing', () => {
    const page = new Page()
    for (const event of [{ type: 'keep' }, { type: 'escape' }] as const) {
      page.send({ type: 'ask_delete', tagId: PORTFOLIO.id })
      expect(page.last).toMatchObject({ command: null, focus: { to: 'keep' } })
      expect(page.rows()).toEqual(['AZ-104 study', '? Portfolio app', 'SC-300 study', 'Writing'])
      page.send(event)
      expect(page.last).toMatchObject({ command: null, focus: { to: 'bin', tagId: PORTFOLIO.id } })
      expect(page.rows()).toEqual(['AZ-104 study', 'Portfolio app', 'SC-300 study', 'Writing'])
    }
  })

  it('a confirmed Delete reads out "… deleted" and moves focus to the next row’s pencil', () => {
    const page = new Page()
    page.send({ type: 'ask_delete', tagId: PORTFOLIO.id })
    page.send({ type: 'confirm_delete' })
    expect(page.command()).toEqual({ type: 'delete', edit: 1, tagId: PORTFOLIO.id })
    // The session log has already read the tags again when the result arrives.
    const after = context({ tags: TAGS.filter((tag) => tag.id !== PORTFOLIO.id) })
    page.send({ type: 'tags_changed' }, after)
    expect(page.last.focus).toBeNull()
    page.send({ type: 'deleted', edit: 1, result: applied({ ...PORTFOLIO, deleted: true }) }, after)
    expect(page.last.focus).toEqual({ to: 'pencil', tagId: SC_300.id })
    expect(page.rows()).toEqual(['AZ-104 study', 'SC-300 study', 'Writing'])
    expect(heard(page.spoken)).toEqual(['Portfolio app deleted'])
  })

  it('after deleting the last row, focus goes to the previous row’s pencil; after the only row, to the New tag field', () => {
    expect(focusAfterRemoval(TAGS.filter((tag) => tag.id !== WRITING.id), WRITING)).toEqual({ to: 'pencil', tagId: SC_300.id })
    expect(focusAfterRemoval([], WRITING)).toEqual({ to: 'new_field' })
    expect(focusAfterRemoval(TAGS.filter((tag) => tag.id !== AZ_104.id), AZ_104)).toEqual({ to: 'pencil', tagId: PORTFOLIO.id })
    // Numbers in order, as the list shows them: after "Week 2" comes "Week 10".
    const week2 = tagRecord(20, 'Week 2')
    const week10 = tagRecord(21, 'Week 10')
    expect(focusAfterRemoval([week10], week2)).toEqual({ to: 'pencil', tagId: week10.id })
  })
})

describe('one row renaming or confirming at a time (D-110)', () => {
  it('a pencil or a bin on another row closes the row that was open, with no change', () => {
    const page = new Page()
    page.send({ type: 'rename', tagId: AZ_104.id })
    page.send({ type: 'rename_text', text: 'Typed but not saved' })
    page.send({ type: 'rename', tagId: WRITING.id })
    expect(page.rows()).toEqual(['AZ-104 study', 'Portfolio app', 'SC-300 study', '✎ Writing'])
    page.send({ type: 'ask_delete', tagId: SC_300.id })
    expect(page.rows()).toEqual(['AZ-104 study', 'Portfolio app', '? SC-300 study', 'Writing'])
    page.send({ type: 'rename', tagId: AZ_104.id })
    expect(page.rows()).toEqual(['✎ AZ-104 study', 'Portfolio app', 'SC-300 study', 'Writing'])
    // The field holds the name again: what was typed before was dropped.
    expect(page.view().rows[0]).toMatchObject({ text: 'AZ-104 study' })
  })

  it('a result for an edit that was replaced is read out, but leaves the open row and focus alone', () => {
    const page = new Page()
    page.send({ type: 'rename', tagId: AZ_104.id })
    page.send({ type: 'rename_text', text: 'AZ-104 exam' })
    page.send({ type: 'save' })
    page.send({ type: 'ask_delete', tagId: WRITING.id })
    expect(page.rows()).toEqual(['AZ-104 study', 'Portfolio app', 'SC-300 study', '? Writing'])
    page.send({ type: 'renamed', edit: 1, result: applied({ ...AZ_104, name: 'AZ-104 exam' }) })
    expect(page.last.focus).toBeNull()
    expect(page.page.row).toMatchObject({ type: 'confirming', tagId: WRITING.id })
    expect(heard(page.spoken)).toEqual(['Renamed to AZ-104 exam'])
  })
})

/** A timer store on a clock, Pomodoro loaded, the TAGS in use. */
function timerWith(): { store: TimerStore; clock: { now: number } } {
  const clock = { now: Date.parse('2026-12-10T14:00:00Z') }
  const store = createTimerStore(() => ({ now: clock.now, timeZone: 'America/Toronto', newId: () => crypto.randomUUID() }))
  store.load(null, ONLY_POMODORO)
  store.setTagsInUse(TAGS)
  return { store, clock }
}

/** The four timer states that matter for the sentence, each with AZ-104 study chosen. */
function timerStates() {
  const { store, clock } = timerWith()
  expect(store.setTag(AZ_104.id)).toBeNull()
  const ready = store.getSnapshot()
  store.act('start')
  clock.now += 5 * 60_000
  store.tick()
  const running = store.getSnapshot()
  store.act('pause')
  const paused = store.getSnapshot()
  store.act('resume')
  clock.now += 20 * 60_000
  store.tick()
  const breakOffered = store.getSnapshot()
  store.act('start')
  clock.now += 60_000
  store.tick()
  const breakRunning = store.getSnapshot()
  return { ready, running, paused, breakOffered, breakRunning, now: clock.now }
}

describe('the current-session sentence (D-102, refined in the PR #12 review)', () => {
  it('the session in progress is a focus session running or paused: never a ready timer or a break', () => {
    const { ready, running, paused, breakOffered, breakRunning } = timerStates()
    expect(sessionTag(running.state)).toBe(AZ_104.id)
    expect(sessionTag(paused.state)).toBe(AZ_104.id)
    expect(sessionTag(ready.state)).toBeNull()
    expect(breakOffered.view.mode).toBe('short_break')
    expect(sessionTag(breakOffered.state)).toBeNull()
    expect(breakRunning.view).toMatchObject({ mode: 'short_break', status: 'running' })
    expect(sessionTag(breakRunning.state)).toBeNull()
    // The tag stays chosen across the break (D-100): it is the session that isn't there.
    expect(breakRunning.state.tagId).toBe(AZ_104.id)
  })

  it('in the tab running the timer, from its timer: shown while the session runs or is paused, left out with a ready timer or a break', () => {
    const states = timerStates()
    const sentenceWith = (snapshot: typeof states.ready): boolean => {
      const page = new Page(context({ timer: timerSessionOf(snapshot) }))
      page.send({ type: 'ask_delete', tagId: AZ_104.id })
      expect(page.last).toMatchObject({ command: null, focus: { to: 'keep' } })
      return page.rows()[0] === '? AZ-104 study +'
    }
    expect(sentenceWith(states.running)).toBe(true)
    expect(sentenceWith(states.paused)).toBe(true)
    expect(sentenceWith(states.ready)).toBe(false)
    expect(sentenceWith(states.breakOffered)).toBe(false)
    expect(sentenceWith(states.breakRunning)).toBe(false)
  })

  it('only for the tag the session has', () => {
    const { running } = timerStates()
    const page = new Page(context({ timer: timerSessionOf(running) }))
    page.send({ type: 'ask_delete', tagId: WRITING.id })
    expect(page.rows()[3]).toBe('? Writing')
  })

  it('in the tab running the timer, it follows the timer while the confirmation is open: a session reaching zero takes it away', () => {
    const { running, breakOffered } = timerStates()
    const page = new Page(context({ timer: timerSessionOf(running) }))
    page.send({ type: 'ask_delete', tagId: AZ_104.id })
    expect(page.rows()[0]).toBe('? AZ-104 study +')
    page.on = context({ timer: timerSessionOf(breakOffered) })
    expect(page.rows()[0]).toBe('? AZ-104 study')
  })

  it('in another tab, the saved timer record is read when the confirmation opens; the row asks once it has been, Keep focused', () => {
    const page = new Page(context({ timer: NOT_HERE }))
    page.send({ type: 'ask_delete', tagId: AZ_104.id })
    expect(page.last).toMatchObject({ command: { type: 'read_session', edit: 1 }, focus: null })
    // Until then the row stays as it was, and Delete can't be pressed.
    expect(page.rows()[0]).toBe('AZ-104 study')
    page.send({ type: 'confirm_delete' })
    expect(page.command()).toBeNull()
    page.send({ type: 'session_read', edit: 1, tagId: AZ_104.id })
    expect(page.last.focus).toEqual({ to: 'keep' })
    expect(page.view().rows[0]).toMatchObject({
      kind: 'confirming',
      sentences: ['Past sessions will show no tag.', 'The current session will be saved without a tag.'],
    })
  })

  it('in another tab: a record with no session for the tag, or none that can be read, leaves the sentence out', () => {
    for (const tagId of [null, WRITING.id]) {
      const page = new Page(context({ timer: NOT_HERE }))
      page.send({ type: 'ask_delete', tagId: AZ_104.id })
      page.send({ type: 'session_read', edit: 1, tagId })
      expect(page.rows()[0]).toBe('? AZ-104 study')
    }
  })

  it('a record read for an earlier confirmation is ignored', () => {
    const page = new Page(context({ timer: NOT_HERE }))
    page.send({ type: 'ask_delete', tagId: AZ_104.id })
    page.send({ type: 'ask_delete', tagId: AZ_104.id })
    page.send({ type: 'session_read', edit: 1, tagId: AZ_104.id })
    expect(page.rows()[0]).toBe('AZ-104 study')
    page.send({ type: 'session_read', edit: 2, tagId: null })
    expect(page.rows()[0]).toBe('? AZ-104 study')
  })

  describe('the saved timer record, checked as on load (savedSessionTag)', () => {
    it('a running or paused focus session gives its tag; a ready timer, a break or no record gives none', () => {
      const states = timerStates()
      const recordOf = (snapshot: typeof states.ready) => structuredClone(toSavedTimer(snapshot.state, states.now))
      expect(savedSessionTag(recordOf(states.running), states.now)).toBe(AZ_104.id)
      expect(savedSessionTag(recordOf(states.paused), states.now)).toBe(AZ_104.id)
      expect(savedSessionTag(recordOf(states.ready), states.now)).toBeNull()
      expect(savedSessionTag(recordOf(states.breakOffered), states.now)).toBeNull()
      expect(savedSessionTag(recordOf(states.breakRunning), states.now)).toBeNull()
      expect(savedSessionTag(undefined, states.now)).toBeNull()
    })

    it('a record that fails a check gives none, even with a session and the tag in it', () => {
      const { running, now } = timerStates()
      const record = toSavedTimer(running.state, now)
      expect(savedSessionTag(structuredClone(record), now)).toBe(AZ_104.id)
      const broken: unknown[] = [
        { ...record, version: 99 },
        { ...record, state: { ...record.state, preset: { ...record.state.preset, focusMinutes: 500 } } },
        // Saved 10 minutes after "now": beyond the clock allowance.
        { ...record, savedAt: new Date(now + 10 * 60_000).toISOString() },
        { ...record, state: { ...record.state, tagId: 'AZ-104 study' } },
        'not a record',
        null,
      ]
      for (const input of broken) {
        expect(savedSessionTag(input, now)).toBeNull()
      }
    })
  })
})

describe('while the tags can’t be read: the read-only view (D-106, D-110)', () => {
  it('shows the last list read with no field and no buttons, and the count from it', () => {
    const page = new Page(context({ tags: null, lastRead: TAGS }))
    expect(page.view()).toMatchObject({ readOnly: true, newTag: null, empty: false, count: '4 of 30 tags' })
    expect(page.view().rows.every((row) => row.kind === 'plain' && !row.actions)).toBe(true)
    expect(page.rows()).toEqual(['AZ-104 study', 'Portfolio app', 'SC-300 study', 'Writing'])
  })

  it('with no list ever read, only the message: no rows and no count', () => {
    expect(new Page(context({ tags: null, lastRead: null })).view()).toMatchObject({ readOnly: true, rows: [], count: null, newTag: null, empty: false })
  })

  it('the stale-list guard: nothing is checked or changed with the last list read; every press does nothing', () => {
    const page = new Page(context({ tags: null, lastRead: TAGS }))
    const events: TagsPageEvent[] = [
      { type: 'new_text', text: 'Spanish' },
      { type: 'add' },
      { type: 'rename', tagId: AZ_104.id },
      { type: 'rename_text', text: 'x' },
      { type: 'save' },
      { type: 'ask_delete', tagId: AZ_104.id },
      { type: 'confirm_delete' },
    ]
    for (const event of events) {
      page.send(event)
      expect(page.last).toMatchObject({ command: null, focus: null })
    }
    expect(page.page).toEqual(TAGS_PAGE_AT_REST)
  })

  it('an edit open when the tags stop being readable closes with no change; focus is left alone', () => {
    const page = new Page()
    page.send({ type: 'rename', tagId: AZ_104.id })
    page.send({ type: 'tags_changed' }, context({ tags: null, lastRead: TAGS }))
    expect(page.last).toMatchObject({ focus: null, command: null })
    expect(page.page.row).toBeNull()
    // It stays closed when they can be read again.
    page.send({ type: 'tags_changed' }, context())
    expect(page.rows()).toEqual(['AZ-104 study', 'Portfolio app', 'SC-300 study', 'Writing'])
  })

  it('the page’s context reads the session log’s snapshot: the fresh list decides, the last list read only draws', () => {
    expect(tagsPageContext({ status: 'stepped_aside', tags: null, lastReadTags: TAGS, tagsPending: false }, NOT_HERE)).toEqual({
      tags: null,
      lastRead: TAGS,
      loading: false,
      timer: NOT_HERE,
    })
  })
})

describe('a change from another tab (D-81, D-103)', () => {
  it('removing the row being renamed closes that edit with no change; focus moves to the next row only if it was in that row', () => {
    const page = new Page()
    page.send({ type: 'rename', tagId: PORTFOLIO.id })
    page.send({ type: 'rename_text', text: 'Typed' })
    page.send({ type: 'tags_changed' }, context({ tags: TAGS.filter((tag) => tag.id !== PORTFOLIO.id) }))
    expect(page.last).toMatchObject({ command: null, focus: { to: 'pencil', tagId: SC_300.id }, onlyIfFocusIn: PORTFOLIO.id })
    expect(page.rows()).toEqual(['AZ-104 study', 'SC-300 study', 'Writing'])
    expect(page.spoken).toEqual([])
  })

  it('removing the row asking to delete closes the confirmation too', () => {
    const page = new Page()
    page.send({ type: 'ask_delete', tagId: WRITING.id })
    page.send({ type: 'tags_changed' }, context({ tags: TAGS.filter((tag) => tag.id !== WRITING.id) }))
    expect(page.last).toMatchObject({ focus: { to: 'pencil', tagId: SC_300.id }, onlyIfFocusIn: WRITING.id })
    expect(page.page.row).toBeNull()
  })

  it('a change that leaves the edited row in place keeps the edit; a renamed row shows its new name', () => {
    const page = new Page()
    page.send({ type: 'rename', tagId: WRITING.id })
    page.send({ type: 'rename_text', text: 'Typed' })
    const french = tagRecord(9, 'French')
    page.send({ type: 'tags_changed' }, context({ tags: tagsInUse([...TAGS, french], 'en') }))
    expect(page.last.focus).toBeNull()
    expect(page.rows()).toEqual(['AZ-104 study', 'French', 'Portfolio app', 'SC-300 study', '✎ Writing'])
    expect(page.view().rows[4]).toMatchObject({ text: 'Typed' })
  })

  it('a rename that meets a delete from another tab closes with no change and no message', () => {
    const page = new Page()
    page.send({ type: 'rename', tagId: WRITING.id })
    page.send({ type: 'rename_text', text: 'Essays' })
    page.send({ type: 'save' })
    const without = context({ tags: TAGS.filter((tag) => tag.id !== WRITING.id) })
    // Its save is under way: the row waits for the result.
    page.send({ type: 'tags_changed' }, without)
    expect(page.page.row).toMatchObject({ type: 'renaming', saving: true })
    page.send({ type: 'renamed', edit: 1, result: { type: 'refused', message: TAG_WORDS.unknownTag } }, without)
    expect(page.last).toMatchObject({ focus: { to: 'pencil', tagId: SC_300.id }, onlyIfFocusIn: WRITING.id })
    expect(page.page.row).toBeNull()
    expect(page.spoken).toEqual([])
  })
})

describe('runTagsPageCommand: each command through the session log, its result back as an event', () => {
  it('adds, renames, deletes and reads the record, sending each result back', async () => {
    const calls: string[] = []
    const events: TagsPageEvent[] = []
    const actions = {
      addTag: async (name: string) => (calls.push(`add ${name}`), applied(tagRecord(9, name))),
      renameTag: async (tagId: string, name: string) => (calls.push(`rename ${tagId} ${name}`), FAILED),
      deleteTag: async (tagId: string) => (calls.push(`delete ${tagId}`), applied({ ...AZ_104, deleted: true })),
      readSessionTag: async () => (calls.push('read'), AZ_104.id),
    }
    const commands: TagsPageCommand[] = [
      { type: 'add', name: 'Spanish' },
      { type: 'rename', edit: 1, tagId: WRITING.id, name: 'Essays' },
      { type: 'delete', edit: 2, tagId: AZ_104.id },
      { type: 'read_session', edit: 3 },
    ]
    for (const command of commands) {
      runTagsPageCommand(actions, command, (event) => events.push(event))
    }
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(calls).toEqual(['add Spanish', `rename ${WRITING.id} Essays`, `delete ${AZ_104.id}`, 'read'])
    expect(events).toEqual([
      { type: 'added', name: 'Spanish', result: applied(tagRecord(9, 'Spanish')) },
      { type: 'renamed', edit: 1, result: FAILED },
      { type: 'deleted', edit: 2, result: applied({ ...AZ_104, deleted: true }) },
      { type: 'session_read', edit: 3, tagId: AZ_104.id },
    ])
  })
})
