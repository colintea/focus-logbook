import { useEffect, useRef, useState } from 'react'
import { TagPageIcon } from '../components/icons.tsx'
import { TagNameField } from '../components/TagNameField.tsx'
import { useTagEdits } from '../storage/useTagEdits.ts'
import { SHELL_WORDS } from './sidebarView.ts'

/** How the field closes. */
export type NewTagEnd =
  /** Enter: this tag's page opens, whether it is new or you had it already. */
  | { readonly type: 'open'; readonly tagId: string }
  /** Esc, or Enter in an empty field: focus goes back to New tag. */
  | { readonly type: 'back' }
  /** The cursor left it: the tag is added, if there was a name, and focus stays where it went. */
  | { readonly type: 'left' }
  /** The same, but New tag was pressed again meanwhile: a new field takes its place. */
  | { readonly type: 'again' }

/**
 * New tag's field at the end of the tags in view (handoff 4.7; D-154, D-186).
 * Enter adds the tag and opens its page, leaving the field adds it and stays,
 * and Esc adds nothing. If it can't be saved, the field stays with what you
 * typed, a message says why, and Enter tries again.
 *
 * One name is added once: while it is being added, neither a second Enter nor
 * the field losing focus adds it again, nor does the focus it loses as it
 * closes, after Esc too.
 */
export function NewTagField({ onEnd }: { readonly onEnd: (end: NewTagEnd) => void }) {
  const edits = useTagEdits()
  const row = useRef<HTMLLIElement>(null)
  const field = useRef<HTMLInputElement>(null)
  const [text, setText] = useState('')
  /** The name is being added, or the field is on its way out: nothing adds it now. */
  const isBusy = useRef(false)
  const hasLeft = useRef(false)

  useEffect(() => field.current?.focus(), [])

  async function add(): Promise<void> {
    if (isBusy.current) {
      return
    }
    isBusy.current = true
    const added = await edits.add(text)
    if (added.type === 'failed') {
      isBusy.current = false
      return
    }
    if (hasLeft.current) {
      onEnd({ type: field.current !== null && document.activeElement === field.current ? 'again' : 'left' })
    } else {
      onEnd(added.type === 'tag' ? { type: 'open', tagId: added.tagId } : { type: 'back' })
    }
  }

  function onKey(key: 'enter' | 'escape'): void {
    if (isBusy.current) {
      return
    }
    hasLeft.current = false
    if (key === 'enter') {
      void add()
    } else {
      isBusy.current = true
      onEnd({ type: 'back' })
    }
  }

  function onLeave(): void {
    hasLeft.current = true
    void add()
  }

  return (
    // It slides in from above: once it is in place, the list scrolls until all of it shows.
    <li ref={row} className="sidebar-new-field" onAnimationEnd={() => row.current?.scrollIntoView({ block: 'nearest' })}>
      <label className="sidebar-field">
        <TagPageIcon />
        <TagNameField field={field} className="sidebar-field-name" label={SHELL_WORDS.newTag} placeholder={SHELL_WORDS.newTag} text={text} onType={setText} onKey={onKey} onLeave={onLeave} />
      </label>
    </li>
  )
}
