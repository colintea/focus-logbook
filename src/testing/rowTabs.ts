/**
 * For tests only (the app never imports it): tabs on one device, each with its
 * session log, its timer, what its finished rows do (rowEdits.ts) and the
 * fields on its card, used as their screens use them. They share the database
 * the test put in place, the one-tab lock and the channel.
 */

import { DB_VERSION } from '../storage/db.ts'
import { createRowEdits, type RowEdits } from '../storage/rowEdits.ts'
import { createSettingEdits, type SettingEdits } from '../storage/settingEdits.ts'
import { createTagEdits, type TagEdits } from '../storage/tagEdits.ts'
import { noteOnCard } from '../timer/cardNote.ts'
import type { SessionRecord } from '../timer/session.ts'
import { type NameEdit, nameStep, runNameStep } from '../timer/taskName.ts'
import { FakeChannels, FakeLocks, FakeTimeouts } from './fakeTabs.ts'
import { type Clock, MINUTE, openTab, type Tab } from './logHarness.ts'
import { type TroubledStorage, troubledStorage } from './troubledStorage.ts'

export type Troubles = Partial<TroubledStorage['trouble']>

export interface RowTab {
  readonly called: string
  readonly tab: Tab
  readonly storage: TroubledStorage
  readonly rows: RowEdits
  readonly tags: TagEdits
  /** The two switches in Settings. */
  readonly settings: SettingEdits
  /** The sessions of its rows, by task name: the newest of each. */
  readonly session: (taskName: string) => SessionRecord
  /** What the note on the card says. */
  readonly note: () => string
  /** Enters a task name on the card, letter by letter, and presses Enter. */
  readonly enter: (name: string) => void
  /** Types at the end of the note on the card, and leaves the cursor in it. */
  readonly write: (text: string) => void
  /** Opens a row, types at the end of its note, letter by letter, and leaves the cursor there. */
  readonly writeInRow: (sessionId: string, text: string) => void
  /** Opens a row, types a name in place of the one there and finishes it. */
  readonly rename: (sessionId: string, name: string) => void
}

export class RowTabs {
  readonly clock: Clock
  readonly channels = new FakeChannels()
  readonly #locks = new FakeLocks()
  readonly #timeouts = new FakeTimeouts()
  #tabs: RowTab[] = []
  #opened = 0

  constructor(clock: Clock) {
    this.clock = clock
  }

  /** How many messages of this type were posted. */
  posted(type: string): number {
    return this.channels.posted.filter(({ message }) => (message as { readonly type?: unknown }).type === type).length
  }

  /** A tab outside the test says that it changed the sessions. */
  sayChanged(): void {
    const channel = this.channels.forTab('elsewhere')()
    channel.postMessage({ type: 'session_saved' })
    this.channels.closeTab('elsewhere')
  }

  /** Lets every tab's storage work, lock grants and messages run until things are quiet. */
  async settle(): Promise<void> {
    for (let round = 0; round < 6; round++) {
      await new Promise((resolve) => setTimeout(resolve, 0))
      await Promise.all(this.#tabs.map(({ tab }) => tab.log.settled()))
    }
  }

  async open(troubles: Troubles = {}): Promise<RowTab> {
    const called = `tab ${++this.#opened}`
    const storage = troubledStorage(this.clock)
    Object.assign(storage.trouble, troubles)
    const tab = openTab({
      clock: this.clock,
      open: storage.open,
      tabs: { locks: this.#locks.forTab(called), openChannel: this.channels.forTab(called), after: this.#timeouts.after, databaseVersion: DB_VERSION },
    })
    const { timer, log } = tab
    const rows = createRowEdits(log, timer)
    const tags = createTagEdits(log)
    const settings = createSettingEdits(log)
    let edit: NameEdit | null = null
    const send = (event: Parameters<typeof nameStep>[1]): void => {
      const { state, view } = timer.getSnapshot()
      const step = nameStep(edit, event, { name: state.taskName, mode: view.mode })
      edit = step.edit
      runNameStep(timer, step, log.earlierTasks())
    }
    const note = (): string => noteOnCard(timer.getSnapshot().state)
    const one: RowTab = {
      called,
      tab,
      storage,
      rows,
      tags,
      settings,
      session: (taskName) => {
        const { sessions, finishedHere } = log.getSnapshot()
        const found = (sessions ?? finishedHere ?? []).filter((session) => session.taskName === taskName).toSorted((a, b) => b.startedAt.localeCompare(a.startedAt))
        if (found.length === 0) {
          throw new Error(`No row for "${taskName}".`)
        }
        return found[0]
      },
      note,
      enter: (name) => {
        timer.holdNote(false)
        send({ type: 'focus' })
        for (let length = 0; length <= name.length; length++) {
          send({ type: 'type', text: name.slice(0, length) })
        }
        send({ type: 'enter' })
      },
      write: (text) => {
        send({ type: 'leave', focusMoved: true })
        timer.holdNote(true)
        for (const letter of text) {
          timer.setNote(note() + letter)
        }
      },
      writeInRow: (sessionId, text) => {
        rows.hold(sessionId)
        for (const letter of text) {
          rows.writeNote(sessionId, rows.noteOf(sessionId) + letter)
        }
      },
      rename: (sessionId, name) => {
        rows.hold(sessionId)
        for (let length = 0; length <= name.length; length++) {
          rows.typeName(sessionId, name.slice(0, length))
        }
        rows.finishName(sessionId)
        rows.hold(null)
      },
    }
    this.#tabs.push(one)
    await this.settle()
    return one
  }

  /** The browser closes the tab: nothing runs, its locks are let go. */
  close({ called }: RowTab): void {
    this.#locks.closeTab(called)
    this.channels.closeTab(called)
    this.#tabs = this.#tabs.filter((other) => other.called !== called)
  }

  /** Use here in `tab`. */
  async useHere({ tab }: RowTab): Promise<void> {
    tab.log.askForTimer()
    await this.settle()
  }

  passes(ms: number): void {
    this.clock.now += ms
    for (const { tab } of this.#tabs) {
      tab.timer.tick()
    }
  }

  /** A whole session, from Start to zero, and its save. An offered break is skipped first. */
  async finish({ tab: { timer } }: RowTab): Promise<void> {
    if (timer.getSnapshot().view.mode !== 'focus') {
      timer.act('skip')
    }
    timer.act('start')
    this.passes(25 * MINUTE)
    await this.settle()
  }
}

/** Everything the browser can do works again. */
export function allWorks({ storage }: RowTab): void {
  Object.assign(storage.trouble, { open: 'works', savesFail: false, readsFail: false, noteReadsFail: false, presetReadsFail: false, timerReadsFail: false, sessionReadsFail: false, settingReadsFail: false, settingSavesFail: false, closesAfterSettingSave: false })
}
