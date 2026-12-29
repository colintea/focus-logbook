import { type KeyboardEvent, useCallback, useLayoutEffect, useRef, useSyncExternalStore } from 'react'
import { useTagsHere } from '../shell/tagsHere.ts'
import { rowTag } from '../stats/finished.ts'
import { useRowEditsSource } from '../storage/useRowEdits.ts'
import { useSessionLog, useSessionLogSource } from '../storage/useSessionLog.ts'
import { settingsInEffect } from '../timer/settings.ts'
import { rowListKey } from '../timer/shortcuts.ts'
import { currentTagPicker, mostRows, TAG_PICKER_WORDS, type TagPickerContext, type TagPickerFocus, tagPickerView, tagPill } from '../timer/tagPicker.ts'
import { TagPicker, type TagPickerHandle } from './TagPicker.tsx'
import { useTagPicker } from './useTagPicker.ts'

/**
 * The tag of a finished session in its open row, and the list it opens
 * (handoff 4.5, 4.7; D-186). A pick changes that session's tag and nothing else
 * (rowEdits.ts). It works whatever the timer does, and its list isn't one of
 * the timer's controls.
 *
 * It asks for the session's tag itself: on a tag's page the rows don't say it,
 * and so only this one draws again when a tag changes. While its list is open
 * the row is held (RowEdits.hold), so it stays, also when its session has to go.
 */
export function RowTag({ id }: { readonly id: string }) {
  const rows = useRowEditsSource()
  const { getSnapshot: logNow, subscribe: subscribeLog } = useSessionLogSource()
  const { tags, lastReadTags } = useSessionLog()
  const { isTucked, pageTag } = useTagsHere()
  const subscribe = useCallback(
    (listener: () => void) => {
      const ends = [rows.subscribe(listener), subscribeLog(listener)]
      return () => ends.forEach((end) => end())
    },
    [rows, subscribeLog],
  )
  const tagNow = (): string | null => rows.tagOf(id)
  const chosen = useSyncExternalStore(subscribe, tagNow, tagNow)

  const handle = useRef<TagPickerHandle>(null)
  const pendingFocus = useRef<Exclude<TagPickerFocus, 'primary' | 'pill'> | null>(null)

  const picker = useTagPicker({
    contextNow: (): TagPickerContext => ({ tags: logNow().tags, isTucked, chosen: tagNow(), mode: null }),
    choose: ({ tagId }) => void rows.setTag(id, tagId, pageTag),
    onFocus: (target) => {
      if (target === 'field' || target === 'picker') {
        pendingFocus.current = target // It isn't in the page yet.
      } else {
        handle.current?.focus('pill') // At once: it would be lost with the list.
      }
    },
    onOpenChange: (isOpen) => rows.hold(isOpen ? id : null),
  })
  useLayoutEffect(() => {
    const target = pendingFocus.current
    pendingFocus.current = null
    if (target !== null) {
      handle.current?.focus(target)
    }
  })

  const context: TagPickerContext = { tags, isTucked, chosen, mode: null }
  const open = currentTagPicker(picker.stored, context)

  function onOtherKey(event: KeyboardEvent<HTMLElement>): void {
    const { closes, stays, preventDefault } = rowListKey(event, { oneLine: tags === null, shortcutsOn: settingsInEffect(logNow()).keyboardShortcuts })
    if (stays) {
      event.stopPropagation()
    }
    if (preventDefault) {
      event.preventDefault()
    }
    if (closes) {
      picker.dispatch({ type: 'close', how: 'escape' })
    }
  }

  return (
    <TagPicker
      ref={handle}
      place="row"
      pill={tagPill(rowTag(chosen, { tags, lastReadTags }))}
      tooltip={TAG_PICKER_WORDS.addTag} // Without the key: T opens the list on the card.
      picker={open === null ? null : tagPickerView(open, context)}
      most={mostRows(context)}
      onOpen={picker.open}
      onEvent={picker.dispatch}
      onOtherKey={onOtherKey}
    />
  )
}
