import { globSync, readFileSync } from 'node:fs'
import { renderToString } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { AZ_104, tagRecord, WRITING } from '../testing/tags.ts'
import { type TagPicker, type TagPickerContext, tagPickerStep, tagPickerView } from '../timer/tagPicker.ts'
import type { Tag } from '../timer/tags.ts'
import { sidebarView, type TuckedAway } from './sidebarView.ts'
import { TagsHereContext, useTagsHere } from './tagsHere.ts'

// D-186, slice R8b's check L2: which tags are tucked away comes from where the
// sidebar gets it, so the tag list and the sidebar can never say different things.

const GARDEN = tagRecord(4, 'Garden')
const READING = tagRecord(5, 'Reading')
const TAGS: readonly Tag[] = [AZ_104, GARDEN, READING, WRITING]
const LOG = { status: 'ready', tab: 'in_charge', sessions: [], todaySeconds: 0, tagSecondsToday: new Map(), tags: TAGS, lastReadTags: TAGS } as const

/** The names in the tag list as it opens, on a page the shell gave this. */
function inList(away: TuckedAway, chosen: string | null): string[] {
  let isTucked: TagPickerContext['isTucked']
  function List(): null {
    ;({ isTucked } = useTagsHere())
    return null
  }
  renderToString(
    <TagsHereContext value={{ away, pageTag: null }}>
      <List />
    </TagsHereContext>,
  )
  const context: TagPickerContext = { tags: TAGS, isTucked, chosen, mode: null }
  const { picker } = tagPickerStep(null, { type: 'open', session: 1 }, context)
  return tagPickerView(picker as TagPicker, context).rows.flatMap(({ kind, label }) => (kind === 'tag' ? [label] : []))
}

describe('the tags a tag list on a page starts with (L2)', () => {
  const tucked = new Set([GARDEN.id, READING.id])

  it('are the ones in view in the sidebar', () => {
    for (const away of [{ tucked, onCard: null }, { tucked, onCard: GARDEN.id }, { tucked: new Set<string>(), onCard: null }]) {
      const { tags, tucked: behindMore } = sidebarView({ kind: 'today' }, null, LOG, away)
      expect(inList(away, null)).toEqual(tags.map(({ name }) => name))
      expect(inList(away, null).filter((name) => behindMore.some((tag) => tag.name === name))).toEqual([])
    }
  })

  it('and a session’s own tag, tucked away or not', () => {
    expect(inList({ tucked, onCard: null }, READING.id)).toEqual(['AZ-104 study', 'Reading', 'Writing'])
  })

  it('nothing else works out which are tucked away', () => {
    const src = new URL('../', import.meta.url)
    const users = globSync('**/*.{ts,tsx}', { cwd: src })
      .map((file) => file.replaceAll('\\', '/'))
      .filter((file) => !file.includes('.test.') && /\btuckedTags\(/.test(readFileSync(new URL(file, src), 'utf8')))
    expect(users.toSorted()).toEqual(['shell/tuckedTags.ts', 'shell/useSidebarTags.ts'])
  })
})
