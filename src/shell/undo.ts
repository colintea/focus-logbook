/**
 * Runs the message's Undo (message.ts), by its button or Ctrl+Z, in the main
 * window or the pop-out, and says what came back.
 */

import type { RowEdits } from '../storage/rowEdits.ts'
import type { TagEdits } from '../storage/tagEdits.ts'
import type { TimerStore } from '../timer/timerStore.ts'
import { type BroughtBack, type Message, type MessageEvent, undoesDelete, undoesTagDelete, undoMessage } from './message.ts'

/** What Undo brought back, or null for nothing: a finished session by its ID, since it has a row of its own (D-179), and a tag by its own, since it has a page (D-186). */
export type CameBack = BroughtBack | { readonly session: string } | { readonly tag: string } | null

/** What is read out in the window where Undo was used, or null when nothing came back. Often focus doesn't move, and nothing else would say it (D-190). */
export function spokenUndo(cameBack: CameBack): string | null {
  return cameBack === null ? null : 'Undone'
}

/** What an Undo works on, and the message it belongs to. */
export interface UndoOf {
  readonly timer: Pick<TimerStore, 'undoStop' | 'undoDelete'>
  readonly rows: Pick<RowEdits, 'undoDelete'>
  readonly tags: Pick<TagEdits, 'undoDelete'>
  /** The message as it is right now. */
  readonly latest: () => Message
  readonly onEvent: (event: MessageEvent) => void
}

/**
 * Undo closes the message and tells `onDone` what came back: at once, but for
 * a finished session and a tag, which have to be saved first. Until then the
 * message stays, and pressing again does nothing. If it can't be saved, the
 * next message says so, and `onDone` isn't called.
 */
export function runUndo({ timer, rows, tags, latest, onEvent }: UndoOf, onDone: (cameBack: CameBack) => void): void {
  const message = latest()
  const isTag = undoesTagDelete(message)
  if (!isTag && !undoesDelete(message)) {
    const cameBack = undoMessage(message, timer)
    onEvent({ type: 'used' })
    onDone(cameBack)
    return
  }
  const onSaved = (cameBack: CameBack): void => {
    if (cameBack === null) {
      return
    }
    onDone(cameBack)
    if (latest().count === message.count) {
      onEvent({ type: 'used' }) // Not one that came meanwhile.
    }
  }
  if (isTag) {
    void tags.undoDelete().then((tag) => onSaved(tag === null ? null : { tag }))
  } else {
    void rows.undoDelete().then((session) => onSaved(session === null ? null : { session }))
  }
}
