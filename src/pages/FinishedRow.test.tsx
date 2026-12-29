import { readFileSync } from 'node:fs'
import { renderToString } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import type { FinishedRow as FinishedRowView } from '../stats/finished.ts'
import type { TypedInRow } from '../storage/rowEdits.ts'
import { SessionLogContext } from '../storage/useSessionLog.ts'
import { type Clock, openTab, toronto } from '../testing/logHarness.ts'
import { troubledStorage } from '../testing/troubledStorage.ts'
import { TimerStoreContext } from '../timer/useTimer.ts'
import { FinishedRow } from './FinishedRow.tsx'

// What a finished session's row says and shows, open and closed (slice R6b;
// handoff 4.5; D-179, D-180), from a server render: the numbers are the brief's
// checks. Its presses, its keys and where focus goes are checked in a headless
// browser, and what typing in it saves in storage/finishedRows.test.ts. The
// tag in an open row has its own tests (RowTag.test.tsx): this tab doesn't know
// the session, and so no tag of it.

const ROW: FinishedRowView = {
  id: '6a9d2f4e-6a1c-4c3e-9f57-2d8e1a7b3c41',
  name: 'Reply to emails',
  hasName: true,
  note: 'Ask Dana\n• the invoice',
  tag: 'Admin',
  start: '1:40 PM',
  length: '25m',
  spokenLength: '25 minutes',
  spoken: 'Reply to emails, Admin, 1:40 PM, 25 minutes, has a note',
}

interface Shown {
  readonly row?: Partial<FinishedRowView>
  readonly typed?: TypedInRow
  readonly open?: boolean
  readonly onCard?: string
  readonly hasTimer?: boolean
  readonly running?: boolean
}

function render({ row = {}, typed, open = true, onCard = 'Write', hasTimer = true, running = false }: Shown = {}): string {
  const clock: Clock = { now: toronto('2026-12-10', '14:30') }
  const tab = openTab({ clock, open: troubledStorage(clock).open })
  const nothing = (): void => undefined
  try {
    return renderToString(
      <TimerStoreContext value={tab.timer}>
        <SessionLogContext value={tab.log}>
          <FinishedRow
            row={{ ...ROW, ...row }}
            typed={typed}
            open={open}
            joined={false}
            card={{ hasTimer, taskName: onCard, view: { mode: 'focus', status: running ? 'running' : 'idle' } }}
            onToggle={nothing}
            onBackToRow={nothing}
            onDelete={nothing}
            onAgain={nothing}
            onDropped={nothing}
          />
        </SessionLogContext>
      </TimerStoreContext>,
    )
  } finally {
    tab.stop()
  }
}

/** The row itself, and the paper under it. */
function parts(html: string): { readonly top: string; readonly paper: string } {
  const at = html.indexOf('<div id=')
  return { top: html.slice(0, at), paper: html.slice(at) }
}

/** Every button and field, by what a screen reader calls it. */
const controls = (html: string): string[] =>
  [...html.matchAll(/<(button|textarea)([^>]*)>([^<]*)/g)].map(([, , attributes, text]) => /aria-label="([^"]*)"/.exec(attributes)?.[1] ?? text)

describe('a closed row', () => {
  it('is one button that says all of it once, with the note’s icon at 15 px (O1, O2, O3)', () => {
    const { top } = parts(render({ open: false }))
    expect(controls(top)).toEqual([ROW.spoken])
    expect(top).toContain('aria-expanded="false"')
    expect(top).toMatch(/<svg class="finished-note-icon" width="15" height="15"/)
    expect(top).toMatch(/<span class="finished-words" aria-hidden="true"/)
    expect(top.match(/has a note/g)).toHaveLength(1)
  })

  it('has nothing under it to focus or to hear (O4)', () => {
    const html = render({ open: false })
    expect(controls(html)).toEqual([ROW.spoken])
    // Its paper comes into the page when it opens (R7b), so there is nothing the button could point at yet.
    expect(html).not.toMatch(/finished-paper|Ask Dana|aria-controls/)
    expect(render()).toMatch(/aria-controls="([^"]+)".*<div id="\1" class="finished-paper"/)
  })

  it('has no icon without a note, or with one of only spaces, and shows no tag it doesn’t have', () => {
    for (const note of ['', ' \n']) {
      expect(render({ open: false, row: { note } })).not.toContain('finished-note-icon')
    }
    expect(render({ open: false, row: { note: '', tag: null } })).not.toContain('finished-meta')
    // Alone, it is still where the tag would be (G3).
    expect(render({ open: false, row: { tag: null } })).toMatch(/<span class="finished-meta"><svg class="finished-note-icon"/)
  })
})

describe('an open row', () => {
  it('is its button, the name, the tag, the note, Delete and Work on this again, in that order (N1, T1, D1, W1; D-186)', () => {
    const html = render()
    expect(controls(html)).toEqual([ROW.spoken, 'Task name', 'Add a tag', 'Note for Reply to emails', 'Delete this session', 'Work on this again'])
    expect(html).toContain('aria-expanded="true"')
    expect(html).not.toContain('inert')
    expect(parts(html).paper).toContain('placeholder="Add a note"')
  })

  it('has its tag as a button instead of the quiet text, and doesn’t say the note’s icon a second time (R1)', () => {
    const { top } = parts(render())
    expect(top).toMatch(/<span class="finished-meta"><button type="button" class="row-tag has-tooltip"[^>]*>.*<\/button><svg class="finished-note-icon"[^>]*aria-hidden="true"/)
    expect(top).not.toMatch(/finished-tag|<span class="finished-meta" aria-hidden/)
    // The name's field and the tag are heard, so what holds them isn't hidden.
    expect(top).toMatch(/<span class="finished-words" data-wraps="true">/)
    // Without a tag or a note too, where a closed row has nothing there.
    expect(render({ row: { tag: null, note: '' } })).toMatch(/<span class="finished-meta"><button type="button" class="row-tag has-tooltip"[^>]*><svg.*?<\/svg><span class="tooltip tooltip-below" aria-hidden="true">Add a tag<\/span><\/button><\/span>/)
  })

  it('a session without a name has "Focus" in its field, and there is no task to work on (N4, W3)', () => {
    const html = render({ row: { name: 'Focus', hasName: false, spoken: 'Focus, 1:40 PM, 25 minutes' } })
    expect(html).toMatch(/<textarea[^>]*aria-label="Task name"[^>]*>Focus<\/textarea>/)
    expect(controls(html)).not.toContain('Work on this again')
  })

  it('Work on this again is hidden for the task on the card, while a session runs, and without the timer (W3)', () => {
    for (const where of [{ onCard: 'reply to EMAILS' }, { running: true }, { hasTimer: false }]) {
      expect(controls(render(where))).toEqual([ROW.spoken, 'Task name', 'Add a tag', 'Note for Reply to emails', 'Delete this session'])
    }
    // Also once another name is typed over it.
    expect(controls(render({ typed: { name: 'Write' } }))).not.toContain('Work on this again')
  })

  it('shows what is typed and couldn’t be saved, also after it was closed (T2)', () => {
    const typed = { name: 'Answer emails', note: 'Ask Dana first' }
    for (const open of [true, false]) {
      expect(render({ open, typed })).toContain('aria-label="Answer emails, Admin, 1:40 PM, 25 minutes, has a note"')
    }
    // Closed, the name shows it, and the icon for a note that was empty. Its field comes back with it when the row opens (R7b).
    expect(render({ open: false, typed, row: { note: '' } })).toMatch(/<span class="finished-name">Answer emails<\/span>.*finished-note-icon/)
    expect(render({ typed })).toMatch(/<textarea[^>]*aria-label="Note for Answer emails"[^>]*>Ask Dana first<\/textarea>/)
  })

  it('has two tooltips, one for each symbol without words: neither has a key (D-194)', () => {
    const html = render()
    expect([...html.matchAll(/<span class="tooltip[^>]*aria-hidden="true">([^<]*)</g)].map(([, words]) => words)).toEqual(['Add a tag', 'Delete this session'])
    expect(html).not.toContain('title=')
    expect(render({ open: false })).not.toContain('tooltip')
  })

  it('Delete is a trash can of 20 px without words, called "Delete this session"; "Work on this again" keeps its words (T1, T2, T4)', () => {
    const html = render()
    expect(html).toMatch(/<button type="button" class="finished-delete has-tooltip" aria-label="Delete this session"><svg width="20" height="20"(?:(?!<\/svg>).)*<\/svg><span class="tooltip finished-delete-tooltip" aria-hidden="true">Delete this session<\/span><\/button>/)
    expect(html).toMatch(/<button type="button" class="finished-button">Work on this again<\/button>/)
  })

  it('shows <b> and <script> in a name, a tag and a note as they were typed', () => {
    const typed = '<b>bold</b><script>alert(1)</script>'
    for (const open of [true, false]) {
      const html = render({ open, row: { name: typed, tag: '<i>tag</i>', note: typed, spoken: `${typed}, 25 minutes` } })
      expect(html).not.toMatch(/<b>|<script|<i>/)
      expect(html).toContain('&lt;b&gt;bold&lt;/b&gt;&lt;script&gt;')
    }
  })
})

describe('up to 560 px (D-191)', () => {
  const css = readFileSync(new URL('./FinishedList.css', import.meta.url), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '')
  /** What `selector` gets there, alone or among others. */
  function narrow(selector: string): string {
    const block = /\n@media \(width <= 560px\) \{([\s\S]*?)\n\}/.exec(css)?.[1] ?? ''
    return [...block.matchAll(/([^{}]+)\{([^{}]*)\}/g)].filter(([, selectors]) => selectors.split(',').some((one) => one.trim() === selector)).map(([, , body]) => body).join('')
  }

  it('two lines, 52 px high: the name and the length, then the start time, and the tag with the icon, also in an open row', () => {
    expect(narrow('.finished-top')).toMatch(/display: grid;[^}]*min-height: 52px;/)
    expect(narrow('.finished-name')).toContain('grid-area: 1 / 2 / 2 / 4;')
    expect(narrow('.finished-length')).toContain('grid-area: 1 / 4;')
    expect(narrow('.finished-start')).toContain('grid-area: 2 / 2;')
    for (const meta of ['.finished-meta', ".finished-row[data-open='true'] .finished-meta"]) {
      expect(narrow(meta)).toContain('grid-area: 2 / 3 / 3 / 5;')
      expect(narrow(meta)).toContain('flex-wrap: nowrap;')
    }
  })

  it('the box around the name and the tag is gone, so they lie over the button themselves (P4)', () => {
    expect(narrow('.finished-words')).toContain('display: contents;')
    expect(narrow('.finished-name')).toContain('position: relative;')
    expect(narrow('.finished-meta')).toContain('position: relative;')
  })

  it('the tag takes no press from the name above it, with a mouse or a finger (P3)', () => {
    const insets = [...css.matchAll(/\.finished-meta > \.row-tag::before \{\s*inset: ([^;]*);/g)].map(([, inset]) => inset)
    expect(insets).toEqual(['0 0 -3px', '0 0 -11px'])
    // Nor does the name's field, reaching up for a finger, take one from the time under it.
    expect(css).toMatch(/@media \(width <= 560px\) and \(pointer: coarse\) \{\s*\.finished-name-field > textarea \{\s*inset: -12px 0 0;/)
  })
})
