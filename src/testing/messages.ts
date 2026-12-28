/**
 * For tests only (the app never imports it): the message at the bottom of a
 * tab, following what its stores say in the order they say it, as
 * shell/useMessage.ts does, on a clock the test moves.
 */

import { messageFromRows, messageFromSettings, messageFromTagEdits, messageFromTags, messageFromTimer, type Message, type MessageEvent, messageStep, messageText, NO_MESSAGE, offersUndo } from '../shell/message.ts'
import type { RowTab } from './rowTabs.ts'

export interface Messages {
  readonly now: () => Message
  readonly text: () => string
  /** Something else that happened to it: its Undo was used, say. */
  readonly send: (event: MessageEvent) => void
  /** So many ms go by, and the message with them if its time is up. */
  readonly pass: (ms: number) => void
}

/** Follows the messages of a tab from now on. */
export function followMessages({ tab, rows, tags, settings }: RowTab): Messages {
  let message = NO_MESSAGE
  let at = 0
  const take = (event: MessageEvent | null): void => {
    message = event === null ? message : messageStep(message, event)
  }
  function follow<Snapshot>(store: { readonly getSnapshot: () => Snapshot; readonly subscribe: (listener: () => void) => () => void }, eventOf: (before: Snapshot, after: Snapshot) => MessageEvent | null): void {
    let before = store.getSnapshot()
    store.subscribe(() => {
      const after = store.getSnapshot()
      take(eventOf(before, after))
      before = after
    })
  }
  follow(tab.timer, (before, after) => messageFromTimer(before, after, at))
  follow(tab.log, messageFromTags)
  follow(rows, (before, after) => messageFromRows(before, after, at))
  follow(tags, (before, after) => messageFromTagEdits(before, after, at))
  follow(settings, (before, after) => messageFromSettings(before, after, at))
  return {
    now: () => message,
    text: () => messageText(message),
    send: take,
    pass: (ms) => {
      at += ms
      take({ type: 'time_up', count: message.count, at })
    },
  }
}

/** Ctrl+Z has something to bring back. */
export const canUndoNow = (messages: Messages): boolean => offersUndo(messages.now())
