import { readFileSync } from 'node:fs'
import { renderToString } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { AZ_104 } from '../testing/tags.ts'
import { type TagPicker as TagPickerState, type TagPickerContext, tagPickerStep, tagPickerView, tagPill } from '../timer/tagPicker.ts'
import { TagPicker } from './TagPicker.tsx'

// Handoff 4.7 (D-176): the card's tag list while the tags can't be read, one
// line on the prototype's menu. Its size and place, and how it closes, are
// checked in a browser. The numbers (P1, P3) are slice R4's checks.

/** The card's pill with its list open. */
function openList(tags: TagPickerContext['tags']): string {
  const context: TagPickerContext = { tags, chosen: AZ_104.id, mode: 'focus' }
  const { picker } = tagPickerStep(null, { type: 'open', session: 1 }, context)
  return renderToString(
    <TagPicker
      ref={null}
      pill={tagPill(AZ_104.name)}
      tooltip="Pick a tag (T)"
      picker={tagPickerView(picker as TagPickerState, context)}
      onOpen={() => undefined}
      onEvent={() => undefined}
    />,
  )
}

describe('the tag list on the card', () => {
  it('while the tags can’t be read: one line, which names what is wrong, with no field and no rows (P1)', () => {
    const html = openList(null)
    expect(html).toContain('<div id="tag-picker" class="tag-picker tag-picker-one-line" popover="manual" role="dialog"')
    expect(html).toContain('aria-describedby="tag-picker-message"')
    expect(html).toContain('<p id="tag-picker-message" class="tag-picker-message">Tags can&#x27;t be changed right now.</p></div>')
    expect(html).not.toMatch(/<input|role="listbox"/)
  })

  it('keeps its old look with the tags read, and so does the filter’s list on History in any state (P3)', () => {
    expect(openList([AZ_104])).toContain('<div id="tag-picker" class="tag-picker" popover="manual" role="dialog"')
    // Only the class above brings the new look.
    const css = readFileSync(new URL('./TagPicker.css', import.meta.url), 'utf8')
    expect(css.match(/--shadow-menu/g)).toHaveLength(1)
    expect(css).toMatch(/\.tag-picker\.tag-picker-one-line \{[^}]*--shadow-menu/)
  })
})
