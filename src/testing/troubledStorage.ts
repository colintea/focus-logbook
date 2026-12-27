/**
 * For tests only (the app never imports it): the real (in-memory) database,
 * with the troubles a browser can give it, switched on and off while a tab
 * runs: it can't be opened, is newer than the app, is held up by an older tab,
 * is closed or cleared by the browser, or its saves or reads fail. Each save
 * that worked is kept, so a test can say how many there were and what was in
 * each.
 */

import { type ClosedReason, DB_NAME, type LogbookStorage, openLogbook, type StepToSave } from '../storage/db.ts'
import type { OpenEvents } from '../storage/sessionLog.ts'
import type { SessionRecord } from '../timer/session.ts'
import type { Clock } from './logHarness.ts'

export interface Trouble {
  /** What the next opening does. Held up by an older tab, it goes on once `letOpen` is called. */
  open: 'works' | 'fails' | 'newer' | 'held_up'
  savesFail: boolean
  timerReadsFail: boolean
  presetReadsFail: boolean
  /** Reads of the living notes. */
  noteReadsFail: boolean
  /** Reads of the sessions, the tags and the settings. */
  readsFail: boolean
  /** Reads of the sessions alone. */
  sessionReadsFail: boolean
  /** Reads of the settings alone. */
  settingReadsFail: boolean
  settingSavesFail: boolean
  /** The browser closes the database right after a setting was saved, before anything else. */
  closesAfterSettingSave: boolean
}

export interface TroubledStorage {
  /** For TabOptions.open. */
  readonly open: (events: OpenEvents) => Promise<LogbookStorage>
  readonly trouble: Trouble
  /** Every timer step saved, in order: one transaction each. */
  readonly saved: StepToSave[]
  /** Sessions saved on their own, without the timer, in order. */
  readonly sessionsAlone: (readonly SessionRecord[])[]
  /** How often the database was asked to open, a save was tried, a finished session was asked to change, and the saved timer and all sessions were read. */
  readonly tries: { opens: number; saves: number; sessionChanges: number; timerReads: number; sessionReads: number }
  /** The older tab closes: an opening it holds up goes on. */
  readonly letOpen: () => void
  /** Holds back the next openings, saves (a setting's apart) or reads of the saved timer, until the returned function is called. */
  readonly hold: (what: 'open' | 'save' | 'timer_read' | 'setting_save') => () => void
  /** The connection closes under the tab, as db.ts closes it. */
  readonly close: (reason: ClosedReason) => void
  /** The same while a save is under way: as in a browser, the connection finishes that save before it is gone. */
  readonly closeDuringSave: (reason: ClosedReason) => void
  /** The browser clears the site's data: the connection closes, and the database is gone. */
  readonly clear: () => Promise<void>
}

const failure = (): never => {
  throw new DOMException('Made up.', 'UnknownError')
}

export function troubledStorage(clock: Clock): TroubledStorage {
  const trouble: Trouble = { open: 'works', savesFail: false, timerReadsFail: false, presetReadsFail: false, noteReadsFail: false, readsFail: false, sessionReadsFail: false, settingReadsFail: false, settingSavesFail: false, closesAfterSettingSave: false }
  const saved: StepToSave[] = []
  const sessionsAlone: (readonly SessionRecord[])[] = []
  const tries = { opens: 0, saves: 0, sessionChanges: 0, timerReads: 0, sessionReads: 0 }
  const held = new Map<string, Promise<void>>()
  let open: { readonly storage: LogbookStorage; readonly events: OpenEvents } | null = null
  let letOpen = (): void => undefined

  async function trySave(save: () => Promise<void>): Promise<void> {
    tries.saves += 1
    await held.get('save')
    if (trouble.savesFail) {
      failure()
    }
    await save()
  }

  const readingAll = (read: () => Promise<unknown[]>) => async () => (trouble.readsFail ? failure() : read())

  function close(reason: ClosedReason): void {
    const closing = open
    open = null
    closing?.storage.close()
    closing?.events.onClosed(reason)
  }

  return {
    trouble,
    saved,
    sessionsAlone,
    tries,
    letOpen: () => letOpen(),
    hold: (what) => {
      let release = (): void => undefined
      held.set(
        what,
        new Promise((resolve) => {
          release = resolve
        }),
      )
      return () => {
        held.delete(what)
        release()
      }
    },
    close,
    closeDuringSave: (reason) => {
      open?.events.onClosed(reason)
      open = null
    },
    clear: async () => {
      close('closed_by_browser')
      await new Promise((resolve, reject) => {
        const request = indexedDB.deleteDatabase(DB_NAME)
        request.onsuccess = resolve
        request.onerror = () => reject(request.error)
      })
    },
    open: async (events) => {
      tries.opens += 1
      await held.get('open')
      if (trouble.open === 'fails') {
        failure()
      }
      if (trouble.open === 'newer') {
        throw new DOMException('The stored version is newer.', 'VersionError')
      }
      if (trouble.open === 'held_up') {
        events.onBlocked()
        await new Promise<void>((resolve) => {
          letOpen = resolve
        })
      }
      const storage = await openLogbook({ ...events, now: () => clock.now })
      open = { storage, events }
      return {
        ...storage,
        saveStep: (step) =>
          trySave(async () => {
            await storage.saveStep(step)
            saved.push(step)
          }),
        saveSessions: (sessions) =>
          trySave(async () => {
            await storage.saveSessions(sessions)
            sessionsAlone.push(sessions)
          }),
        changeSession: async (sessionId, decide, notes) => {
          tries.sessionChanges += 1
          await held.get('save')
          const failing = trouble.savesFail
          await storage.changeSession(sessionId, (stored) => (failing ? failure() : decide(stored)), notes)
        },
        changeTags: async (decide) => {
          await held.get('save')
          await storage.changeTags((stored) => {
            const write = decide(stored)
            if (trouble.savesFail) {
              failure()
            }
            if (write.step !== null) {
              saved.push(write.step)
            }
            return write
          })
        },
        readTimer: async () => {
          tries.timerReads += 1
          await held.get('timer_read')
          return trouble.timerReadsFail ? failure() : storage.readTimer()
        },
        readPresets: async () => (trouble.presetReadsFail ? failure() : storage.readPresets()),
        readNotes: async () => (trouble.noteReadsFail ? failure() : storage.readNotes()),
        readSessions: () => {
          tries.sessionReads += 1
          return trouble.sessionReadsFail ? failure() : readingAll(storage.readSessions)()
        },
        readTags: readingAll(storage.readTags),
        readSettings: async () => (trouble.settingReadsFail ? failure() : readingAll(storage.readSettings)()),
        saveSetting: async (record) => {
          await held.get('setting_save')
          if (trouble.settingSavesFail) {
            failure()
          }
          await storage.saveSetting(record)
          if (trouble.closesAfterSettingSave) {
            close('closed_by_browser')
          }
        },
      }
    },
  }
}
