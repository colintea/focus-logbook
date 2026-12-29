import { readFileSync } from 'node:fs'
import { renderToString } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { AZ_104, tagRecord, WRITING } from '../testing/tags.ts'
import { mostRows, type TagPicker as TagPickerState, type TagPickerContext, type TagPickerEvent, tagPickerStep, tagPickerView, tagPill } from '../timer/tagPicker.ts'
import { MAX_TAGS, type Tag } from '../timer/tags.ts'
import { ROWS_SHOWN } from './listPlace.ts'
import { TagPicker, type TagPlace } from './TagPicker.tsx'

// Handoff 4.7 (D-101, D-176, D-186): the tag and its list, on the card and in a
// finished session's row, from a server render. What is in the list comes from
// timer/tagPicker.ts, with its own tests; its size and place, real presses and
// keys, and where focus goes are checked in a headless browser. The numbers are
// slice R8b's checks.

const TAGS: readonly Tag[] = [AZ_104, WRITING]
const typed = (text: string): TagPickerEvent => ({ type: 'text', text })
const DOWN: TagPickerEvent = { type: 'move', by: 1 }

interface Shown {
  readonly place?: TagPlace
  readonly tags?: TagPickerContext['tags']
  readonly chosen?: Tag | null
}

/** The tag with its list open, after `events`. */
function openList({ place = 'card', tags = TAGS, chosen = AZ_104 }: Shown = {}, ...events: TagPickerEvent[]): string {
  const context: TagPickerContext = { tags, chosen: chosen?.id ?? null, mode: place === 'card' ? 'focus' : null }
  let picker: TagPickerState | null = null
  for (const event of [{ type: 'open', session: 1 } as const, ...events]) {
    ;({ picker } = tagPickerStep(picker, event, context))
  }
  return render(place, chosen, tagPickerView(picker as unknown as TagPickerState, context), mostRows(context))
}

function render(place: TagPlace, chosen: Tag | null, picker: ReturnType<typeof tagPickerView> | null, most = 0): string {
  return renderToString(
    <TagPicker ref={null} place={place} pill={tagPill(chosen?.name ?? null)} picker={picker} most={most} onOpen={() => undefined} onEvent={() => undefined} />,
  )
}

/** Each row, as its attributes and what is in it. */
const rowsIn = (html: string): string[] => [...html.matchAll(/<li ([\s\S]*?)<\/li>/g)].map(([, row]) => row)
const labelIn = (row: string): string | undefined => /class="tag-picker-label"[^>]*>([^<]*)</.exec(row)?.[1]

const css = readFileSync(new URL('./TagPicker.css', import.meta.url), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '')
/** What the styles say for exactly this selector, outside any @media or @supports. */
const styleOf = (selector: string): string => css.split('\n}\n').find((rule) => rule.trimStart().startsWith(`${selector} {`)) ?? ''

describe('the tag list', () => {
  it('while the tags can’t be read: one line, which names what is wrong, with no field and no rows (D-176)', () => {
    for (const place of ['card', 'row'] as const) {
      const id = place === 'card' ? 'tag-picker' : 'row-tag-picker'
      const html = openList({ place, tags: null })
      expect(html).toContain(`<div id="${id}" class="tag-picker tag-picker-one-line" popover="manual" role="dialog"`)
      expect(html).toContain(`aria-describedby="${id}-message"`)
      expect(html).toContain(`<p id="${id}-message" class="tag-picker-message">Tags can&#x27;t be changed right now.</p></div>`)
      expect(html).not.toMatch(/<input|role="listbox"/)
    }
  })

  it('is the field, then the rows, each with its icon, and a check on the one it has (L1)', () => {
    const html = openList()
    expect(html).toMatch(/<input [^>]*role="combobox"[^>]*aria-label="Find or add a tag"[^>]*placeholder="Find or add a tag"/)
    const rows = rowsIn(html)
    expect(rows.map(labelIn)).toEqual(['AZ-104 study', 'Writing', 'No tag'])
    expect(rows.map((row) => row.includes('tag-picker-check'))).toEqual([true, false, false])
    expect(rows.map((row) => row.match(/<svg/g)?.length)).toEqual([2, 1, 1])
    // The check is heard as part of the name.
    expect(rows[0]).toContain('aria-label="AZ-104 study, current"')
    expect(rowsIn(openList({}, typed('Piano'))).map(labelIn)).toEqual(['Add &quot;Piano&quot;'])
  })

  it('is a dialog called "Tag", and not a modal one: the message at the bottom has to be heard too (P6)', () => {
    for (const html of [openList(), openList({ place: 'row' }), openList({ tags: null })]) {
      expect(html).toMatch(/role="dialog" aria-label="Tag"/)
      expect(html).not.toContain('aria-modal')
    }
  })

  it('without rows there is no list to announce, and the field says it isn’t expanded (P5)', () => {
    const empty = openList({ tags: [], chosen: null })
    expect(empty).toMatch(/role="combobox"[^>]*aria-expanded="false"/)
    expect(empty).not.toMatch(/role="listbox"|aria-controls="tag-picker-list"/)
    const full = openList()
    expect(full).toMatch(/role="combobox"[^>]*aria-expanded="true" aria-controls="tag-picker-list"/)
    expect(full).toMatch(/<ul id="tag-picker-list"[^>]*role="listbox"/)
  })

  it('the highlighted row is the field’s, and while there is one the styles color no row under the mouse (P3)', () => {
    const atRest = openList()
    expect(atRest).toContain('data-highlighted="false"')
    expect(atRest).not.toMatch(/aria-selected|aria-activedescendant/)
    const moved = openList({}, DOWN)
    expect(moved).toContain('data-highlighted="true"')
    expect(moved).toContain(`aria-activedescendant="tag-picker-option-${WRITING.id}"`)
    expect(rowsIn(moved).map((row) => row.includes('aria-selected="true"'))).toEqual([false, true, false])
    // The one rule for the mouse waits for that.
    expect([...css.matchAll(/^ *(.*:hover.*) \{$/gm)].map(([, selector]) => selector)).toEqual([".tag-picker-list[data-highlighted='false'] > .tag-picker-option:hover"])
  })

  it('every row has its name as a tooltip, for when it is cut short (P4)', () => {
    for (const row of rowsIn(openList())) {
      expect(row).toMatch(/class="tag-picker-option has-tooltip"/)
      expect(row).toMatch(/class="tag-picker-label" data-may-be-cut=""/)
      expect(row).toContain(`<span class="tooltip tag-picker-tooltip" aria-hidden="true">${labelIn(row)}</span>`)
    }
    // It is placed on the window: the rows scroll, and would cut it off.
    expect(css).toMatch(/\.tag-picker-tooltip \{\s*position: fixed;/)
  })

  it('at 30 tags the limit is a line and no row, and is read out once (L4)', () => {
    const thirty = Array.from({ length: MAX_TAGS }, (_, index) => tagRecord(index + 10, `tag ${index + 1}`))
    const html = openList({ tags: thirty, chosen: null }, typed('Piano'))
    expect(rowsIn(html)).toEqual([])
    expect(html).toContain('<p class="tag-picker-limit" aria-hidden="true">You can have up to 30 tags.</p>')
    expect(html).toContain('<p class="visually-hidden" role="status">You can have up to 30 tags.</p>')
    // The region was there before it had anything to say.
    expect(openList({ tags: thirty, chosen: null })).toContain('<p class="visually-hidden" role="status"></p>')
  })

  it('shows <b> in a tag’s name, and in what you type, as it was typed', () => {
    const bold = tagRecord(9, '<b>Bold</b>')
    for (const place of ['card', 'row'] as const) {
      const html = openList({ place, tags: [bold], chosen: bold }) + openList({ place }, typed('<b>new</b>'))
      expect(html).not.toContain('<b>')
      // On the tag and in the list, and on the row that adds one.
      expect(html.split('&lt;b&gt;Bold&lt;/b&gt;').length - 1).toBeGreaterThanOrEqual(3)
      expect(html).toContain('Add &quot;&lt;b&gt;new&lt;/b&gt;&quot;')
    }
  })
})

describe('its size and place (D-191)', () => {
  it('more than five and a half rows scroll, as listPlace.ts counts too, and a row is 40 px high, or 44 for a finger', () => {
    expect(css.match(/max-height: calc\([\d.]+ \* [^;]*;/g)).toEqual([`max-height: calc(${ROWS_SHOWN} * var(--list-row));`])
    expect(styleOf('.tag-picker')).toContain('--list-row: 2.5rem;')
    expect(css).toMatch(/@media \(pointer: coarse\) \{[^@]*\.tag-picker \{\s*--list-row: var\(--size-hit\);\s*\}/)
    // The field too: useListPlace.ts takes its height for a row's.
    expect(styleOf('.tag-picker-field')).toContain('height: var(--list-row);')
    expect(styleOf('.tag-picker-option,\n.tag-picker-limit')).toContain('min-height: var(--list-row);')
    // And it has no size of its own.
    expect(readFileSync(new URL('./useListPlace.ts', import.meta.url), 'utf8')).not.toMatch(/\d{2,}/)
  })

  it('it starts 6 px left of its tag, on the card and in a row, in every window', () => {
    expect(css.match(/--list-start: [^;]*;/g)).toEqual(['--list-start: 6px;'])
    expect(css).not.toMatch(/@media[^{]*width/)
  })
})

describe('on the card and in a row', () => {
  it('each has its own IDs, and only the tag whose list is open is its anchor', () => {
    const idsOf = (html: string): string[] => [...html.matchAll(/ (?:id|aria-controls)="([^"]+)"/g)].map(([, id]) => id)
    const card = idsOf(openList({}, DOWN))
    const row = idsOf(openList({ place: 'row' }, DOWN))
    expect(row).toHaveLength(card.length)
    expect(card.filter((id) => row.includes(id))).toEqual([])
    expect(css.match(/anchor-name: --open-tag/g)).toHaveLength(1)
    expect(css).toMatch(/\.card-tag\[aria-expanded='true'\],\n\.row-tag\[aria-expanded='true'\] \{\s*anchor-name: --open-tag;/)
  })

  it('only on the card are they the timer’s controls (D-77, R5)', () => {
    expect(openList().match(/data-timer-control/g)).toHaveLength(2)
    expect(openList({ place: 'row' }) + openList({ place: 'row', tags: null })).not.toContain('data-timer-control')
  })

  it('the tag says what it is, and whether its list is open (R1)', () => {
    expect(render('row', AZ_104, null)).toBe(
      '<button type="button" class="row-tag" data-chosen="true" aria-label="Tag: AZ-104 study. Change tag" aria-haspopup="dialog" aria-expanded="false"><span class="row-tag-text">AZ-104 study</span></button>',
    )
    expect(render('row', null, null)).toMatch(/data-chosen="false".*>Add a tag</)
    expect(openList({ place: 'row' })).toMatch(/class="row-tag"[^>]*aria-expanded="true" aria-controls="row-tag-picker"/)
  })

  it('both take their own presses in a row, where the words let them through to the button under it', () => {
    const rowCss = readFileSync(new URL('./FinishedList.css', import.meta.url), 'utf8')
    expect(rowCss).toMatch(/\.finished-words,[^{}]*\{[^}]*pointer-events: none;/)
    expect(styleOf('.tag-picker')).toContain('pointer-events: auto;')
    expect(styleOf('.row-tag')).toContain('pointer-events: auto;')
  })
})
