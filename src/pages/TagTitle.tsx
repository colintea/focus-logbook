import { type RefObject, useEffect, useEffectEvent, useRef, useState } from 'react'
import { TagNameField } from '../components/TagNameField.tsx'
import { TAG_PAGE_WORDS } from '../stats/tagPage.ts'
import { useTagEdits } from '../storage/useTagEdits.ts'

export interface TagTitleProps {
  readonly tagId: string
  readonly name: string
  /** The tags can't be read: the title is only text. */
  readonly readOnly: boolean
  readonly field: RefObject<HTMLInputElement | null>
  /** The cursor came into the title, or left it. */
  readonly onNaming: (isNaming: boolean) => void
}

/**
 * The title of a tag's page: a field with the tag's name (handoff 4.7; D-154,
 * D-186). A new name counts when you finish it. What becomes of it is decided
 * in storage/tagEdits.ts; one that couldn't be saved stays in the field, and
 * leaving it again tries again.
 *
 * The h1 around it takes focus without the field: that is where "focus goes to
 * the page's title" goes (focus.ts), and where Enter and Esc leave it, so the
 * next key is never typed into the name.
 *
 * A name too long for its place ends in "…", with a tooltip, but not while the
 * cursor is in it.
 */
export function TagTitle({ tagId, name, readOnly, field, onNaming }: TagTitleProps) {
  const edits = useTagEdits()
  const heading = useRef<HTMLHeadingElement>(null)
  /** What the field says since you typed in it, or null for the tag's name. */
  const [typed, setTyped] = useState<string | null>(null)
  // The same, for a key, a save's result or the page going, before React re-renders.
  const latestTyped = useRef<string | null>(null)
  const [isNaming, setNaming] = useState(false)

  function type(text: string | null): void {
    latestTyped.current = text
    setTyped(text)
  }

  async function finish(): Promise<void> {
    const text = latestTyped.current
    if (text !== null && (await edits.rename(tagId, text)) === 'done' && latestTyped.current === text) {
      type(null)
    }
  }

  function onKey(key: 'enter' | 'escape'): void {
    if (key === 'escape') {
      type(null)
    }
    heading.current?.focus({ preventScroll: true }) // Which leaves the field, and so finishes the name.
  }

  function onEnter(): void {
    setNaming(true)
    onNaming(true)
  }

  function onLeave(): void {
    setNaming(false)
    onNaming(false)
    void finish()
  }

  // Another page opens with the cursor still in the field, with Back, say: that finishes the name too, and fires no blur.
  const onLeavingPage = useEffectEvent(() => {
    if (isNaming) {
      void finish()
    }
  })
  useEffect(() => () => onLeavingPage(), [])

  return (
    <h1 ref={heading} className={isNaming ? 'page-title tag-title' : 'page-title tag-title has-tooltip'} tabIndex={-1}>
      {readOnly ? (
        <span className="tag-title-name" data-may-be-cut="">
          {name}
        </span>
      ) : (
        <TagNameField
          field={field}
          className="tag-title-name"
          label={TAG_PAGE_WORDS.name}
          text={typed ?? name}
          mayBeCut
          onEnter={onEnter}
          onType={type}
          onKey={onKey}
          onLeave={onLeave}
        />
      )}
      <span className="tooltip tooltip-inside" aria-hidden="true">
        {typed ?? name}
      </span>
    </h1>
  )
}
