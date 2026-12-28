import { useEffect, useEffectEvent, useRef, useState } from 'react'
import { addForList } from '../storage/tagEdits.ts'
import { useSessionLogSource } from '../storage/useSessionLog.ts'
import { useTagEdits } from '../storage/useTagEdits.ts'
import { currentTagPicker, focusAfterPick, type TagPicker, type TagPickerCommand, type TagPickerContext, type TagPickerEvent, type TagPickerFocus, tagPickerStep } from '../timer/tagPicker.ts'

/** What the tag list is for: the tag on the card, or a finished session's. */
export interface TagPickerHost {
  /** The tags, the one it has now and the timer's mode, right now. */
  readonly contextNow: () => TagPickerContext
  /** Before anything happens: the card catches up with the clock. */
  readonly before?: () => void
  readonly choose: (command: Extract<TagPickerCommand, { readonly type: 'choose' }>) => void
  /** Where focus goes. Asked before React re-renders, so while it is still where you left it. */
  readonly onFocus: (target: TagPickerFocus) => void
  /** The list opened, or closed. After a pick that has been made by then. */
  readonly onOpenChange: (isOpen: boolean) => void
}

export interface TagPickerInUse {
  /** The list as it was last left, for the render: currentTagPicker says what is left of it. */
  readonly stored: TagPicker | null
  /** The list as it stands right now, for a key or a change that comes before React re-renders. */
  readonly now: () => TagPicker | null
  /** What this render shows is the list as it was last left, so what takes focus is in the page, or gone. */
  readonly isShown: () => boolean
  readonly open: () => void
  readonly dispatch: (event: TagPickerEvent) => void
  readonly set: (next: TagPicker | null) => void
}

/**
 * An open tag list's state (tagPicker.ts has its rules; D-101, D-107, D-186),
 * on the card and in a finished session's row: it runs each event, adds a tag
 * that was asked for, and follows the tags. A change in another tab shows at
 * once, and if they can't be read any more the list closes with no change.
 */
export function useTagPicker({ contextNow, before, choose, onFocus, onOpenChange }: TagPickerHost): TagPickerInUse {
  const log = useSessionLogSource()
  const edits = useTagEdits()
  const [stored, setStored] = useState<TagPicker | null>(null)
  const latest = useRef<TagPicker | null>(null)
  // Numbers each opening, so an added tag finds the list it came from.
  const openings = useRef(0)

  function set(next: TagPicker | null): void {
    const last = latest.current
    if (next === last) {
      return
    }
    latest.current = next
    setStored(next)
    if ((next === null) !== (last === null)) {
      onOpenChange(next !== null)
    }
  }

  function dispatch(event: TagPickerEvent): void {
    before?.()
    const { picker, command, focus } = tagPickerStep(latest.current, event, contextNow())
    if (command?.type === 'choose') {
      choose(command)
    }
    set(picker)
    if (focus !== null) {
      onFocus(focus)
    }
    if (command?.type === 'create') {
      void addForList(edits, log, command.name).then((result) => dispatch({ type: 'created', session: command.session, result }))
    }
  }

  function open(): void {
    openings.current += 1
    dispatch({ type: 'open', session: openings.current })
  }

  // Decided now, while the list is still in the page and has focus.
  const onLogChange = useEffectEvent(() => {
    const last = latest.current
    const context = contextNow()
    const next = currentTagPicker(last, context)
    set(next)
    if (last !== null && next === null) {
      onFocus(focusAfterPick(context))
    } else if (last?.readable === false && next?.readable === true) {
      onFocus('field') // The one line made way for the field and the rows.
    }
  })
  const { subscribe } = log
  useEffect(() => subscribe(() => onLogChange()), [subscribe])

  return { stored, now: () => currentTagPicker(latest.current, contextNow()), isShown: () => latest.current === stored, open, dispatch, set }
}
