/**
 * One tab runs the timer (spec 3.2; D-81, D-88). With Logbook open in several
 * tabs on one device, only the tab holding a Web Lock runs the timer and
 * writes its record; the others wait, and their Timer page offers Use here.
 *
 * The rules live here, with the browser's parts passed in (navigator.locks, a
 * BroadcastChannel, setTimeout), so tests run several "tabs" on fakes:
 *
 * - The first tab takes the lock. Every other tab queues a request for it, so
 *   when the tab in charge closes or crashes, the browser frees the lock and
 *   a waiting tab takes over by itself.
 * - Use here asks the tab in charge, by a channel message, to hand over. It
 *   stops its timer (the session log saves it and closes any popover or
 *   prompt without applying it), answers with a hand-over message, releases
 *   the lock and waits like the others. The lock is never taken by force (no
 *   `steal`): if the tab in charge doesn't answer within about 3 seconds, the
 *   page asks you to close it.
 * - If something in the tab in charge isn't saved and can't be (it stepped
 *   aside for a newer database version, say), its hand-over message carries
 *   the timer, the sessions, the presets and the notes it couldn't save
 *   instead (D-89, D-93, D-178); otherwise it carries nothing, and the stored
 *   record is read.
 *   A tab that never read the stored timer (its database couldn't be opened)
 *   sends its own only if a session was started there, with the moment the
 *   first one was; the tab taking over ends the stored timer at that moment.
 *   Without one it sends no timer, only the presets added there (D-172). What
 *   to send is up to the session log: this module passes it on, unchecked and
 *   unchanged. A message and a lock grant can arrive in
 *   either order, so the tab that pressed Use here, once it has the lock,
 *   waits for the message (about 3 seconds at most, for a tab that crashed
 *   before sending it) before it takes the timer. Each Use here has its own
 *   ID, which the hand-over message repeats, so no other tab uses it.
 * - Locks are granted in the order they were asked for, so with three tabs
 *   the lock could reach a tab other than the one that pressed Use here. The
 *   tab that pressed it first holds a second lock, the handover lock, until
 *   it has the timer; any other tab that gets the timer lock meanwhile lets
 *   it go again and queues behind it.
 * - A tab is out of date once a newer version of Logbook in another tab has
 *   upgraded the database (it stepped aside, D-85), or when its database
 *   turns out to be newer than it can open (D-95). From then on it never
 *   takes the timer: it stops waiting for the lock, lets go of the handover
 *   lock and shows a reload message instead of Use here. A tab running the
 *   timer when it finds out keeps it until Use here is pressed in another
 *   tab (D-85, D-89), then steps back the same way instead of waiting.
 * - Use here carries the asking tab's database version. The tab in charge
 *   turns away a request from an older version with a reload reply and
 *   hands nothing over, so code that can't read the timer never gets it; the
 *   asking tab then steps back as out of date (D-95).
 * - Where the browser has no Web Locks (an insecure context, such as the dev
 *   server opened from a phone over plain HTTP), the tab runs the timer
 *   without coordination (D-88), and being out of date changes nothing. The
 *   same goes when the browser refuses the first request for the lock (all
 *   site data blocked): no tab can have it. A request that was only stopped
 *   isn't a refusal, and one refused later changes nothing, because another
 *   tab may have the timer.
 * - The tab in charge tells the others when it saves a session, so their
 *   Today's total follows (D-82).
 * - Any tab that changes a tag tells the others, so they read their tags
 *   from the database again (D-103). The notice carries no tag data, so
 *   there is nothing in it to trust; older tabs (8b and before) don't know
 *   it and ignore it, like any message they can't read.
 * - Any tab that changes a setting tells the others the same way, so they
 *   read their settings again (D-114). Older tabs (9c and before) ignore it.
 */

import { APP_NAME } from '../appName.ts'

/** The lock held by the tab that runs the timer. */
export const TIMER_LOCK = 'logbook.timer'
/** Held by the tab whose Use here is under way, until it runs the timer. */
export const HANDOVER_LOCK = 'logbook.timer.handover'
/** The BroadcastChannel the tabs talk on. */
export const TAB_CHANNEL = 'logbook'
/** How long Use here waits for the tab in charge before saying to close it (D-81). */
export const ANSWER_TIMEOUT_MS = 3000
/**
 * How long the tab that pressed Use here, once it has the lock, waits for the
 * hand-over message before reading the stored timer: only a tab in charge
 * that crashed before sending it makes it wait this long (D-89).
 */
export const MESSAGE_WAIT_MS = 3000

/**
 * The database version a Use here request counts as when it carries none:
 * it comes from a slice 8a tab, whose database is version 3 (D-95).
 */
export const UNVERSIONED_REQUEST_VERSION = 3

/**
 * - `starting`: asking for the lock.
 * - `in_charge`: this tab runs the timer.
 * - `handing_over`: another tab pressed Use here; stopping and saving the timer before letting go.
 * - `waiting`: another tab runs the timer.
 * - `asking`: Use here was pressed here; waiting for the tab in charge to hand over, and then for its hand-over message.
 * - `no_answer`: the tab in charge didn't hand over within about 3 seconds.
 * - `out_of_date`: a newer version of Logbook runs in another tab, so this one never takes the timer; reload it (D-95).
 * - `uncoordinated`: no Web Locks, or the browser refused them, so this tab runs the timer without the one-tab rule.
 */
export type TabRole =
  | 'starting'
  | 'in_charge'
  | 'handing_over'
  | 'waiting'
  | 'asking'
  | 'no_answer'
  | 'out_of_date'
  | 'uncoordinated'

/** The words of the message on the card in a tab that doesn't run the timer, and of its button (handoff 4.15; D-163). */
export const TAB_WORDS = {
  elsewhere: `${APP_NAME} is open in another tab`,
  timerThere: 'The timer is in that tab.',
  useHere: 'Use here',
  /** Once Use here was pressed, until the timer is here. */
  moving: 'Moving it here',
  noAnswer: "The other tab isn't answering",
  closeIt: 'Close it to use the timer here.',
  outOfDate: `${APP_NAME} was updated in another tab`,
  reloadHere: 'Reload this tab to use the timer here.',
  reloadTab: 'Reload tab',
  /** Once Reload tab was pressed in the tab with the timer (D-176). */
  reloading: 'Reloading',
  upgrading: `Close other ${APP_NAME} tabs to finish updating`,
  carriesOn: "This one carries on by itself once they're closed.",
} as const

/** Does this tab show the message that another tab has the timer? */
export function timerIsElsewhere(role: TabRole): boolean {
  return role === 'handing_over' || role === 'waiting' || role === 'asking' || role === 'no_answer'
}

/** What the coordinator uses of navigator.locks. The browser's LockManager fits. */
export interface TabLocks {
  request(name: string, options: LockOptions, callback: (lock: Lock | null) => Promise<void> | undefined): Promise<unknown>
}

/** What the coordinator uses of a BroadcastChannel. */
export interface TabChannel {
  postMessage(message: unknown): void
  onmessage: ((event: MessageEvent) => void) | null
  close(): void
}

/** The browser's parts. */
export interface TabDevice {
  /** navigator.locks, or undefined where the browser has none (an insecure context). */
  readonly locks: TabLocks | undefined
  /** Opens the channel to the other tabs, or returns undefined where there is none. Called at each start. */
  readonly openChannel: () => TabChannel | undefined
  /** Runs `run` after `ms`, and returns what cancels it. setTimeout in the app. */
  readonly after?: (ms: number, run: () => void) => () => void
  /**
   * The database version this tab's code opens (DB_VERSION in the app): sent
   * with Use here, and compared with the one a request carries (D-95). Passed
   * in, so this module never imports the database code.
   */
  readonly databaseVersion: number
}

/**
 * What a tab in charge with something unsaved that it can't save sends in its
 * hand-over message at Use here (D-89, D-172). Untrusted on arrival: the tab
 * taking over checks it all before use.
 */
export interface HandedOver {
  /**
   * The timer in its stored format, with its format version (D-87), or null
   * for none: the sender never read the stored timer and no session was
   * started there, so the stored one is the one to use (D-172).
   */
  readonly timer: unknown
  /** The finished sessions it still holds unsaved. */
  readonly sessions: readonly unknown[]
  /** The presets it changed since its last save (D-93; a 7b tab sends none). */
  readonly presets: readonly unknown[]
  /**
   * The living notes it couldn't save, each with the stored version it was
   * made from (D-178): `{ note, madeFrom }`, with null for none stored, and no
   * `madeFrom` if that isn't known. Missing when there are none, as from every
   * tab before slice R6a.
   */
  readonly notes?: readonly unknown[]
  /** What was written in a break and isn't in its session yet (D-178). Missing when there is nothing. */
  readonly written?: readonly unknown[]
  /** What some of the `sessions` were before they were renamed or deleted while they waited, for their tasks' living notes (D-179). Missing when there is nothing. */
  readonly changed?: readonly unknown[]
  /**
   * Only from a tab that never read the stored timer: when the first session
   * was started over it, UTC, ISO 8601. The stored timer ends at that moment
   * (D-172). Missing when the timer sent takes the stored one's place, as
   * from every tab before slice R1.
   */
  readonly firstStartedAt?: unknown
}

/** What the coordinator asks of the rest of the app. */
export interface TabHandlers {
  /**
   * This tab now runs the timer. With `handedOver`, the tab that had it
   * sent what it couldn't save (D-89, D-172); with null, everything is saved,
   * so read the saved timer (D-88).
   */
  readonly takeCharge: (handedOver: HandedOver | null) => void
  /**
   * Another tab pressed Use here: stop the timer here and save it. Settles
   * with null if nothing is left unsaved here, or with what to send because
   * it couldn't be saved (D-89, D-172). The hand-over message goes out, and
   * the lock is released, once this settles; if it fails, the message carries
   * nothing.
   */
  readonly handOver: () => Promise<HandedOver | null>
  /** Another tab saved a session: read the saved sessions again (D-82, D-135). Nothing comes with it. */
  readonly sessionSavedElsewhere: () => void
  /** Another tab changed a tag: read the tags from the database again (D-103). Nothing comes with it. */
  readonly tagsChangedElsewhere: () => void
  /** Another tab changed a setting: read the settings from the database again (D-114). Nothing comes with it. */
  readonly settingsChangedElsewhere: () => void
  /** The role changed. */
  readonly onRole: (role: TabRole) => void
}

export interface TabCoordinator {
  readonly role: () => TabRole
  /** Asks for the lock and starts listening. Returns what stops it all and lets the lock go. */
  readonly start: () => () => void
  /** Use here: asks the tab in charge to hand the timer over (D-81). Only while waiting. */
  readonly askForTimer: () => void
  /** Tells the other tabs a session was saved, so they read the saved sessions again (D-82, D-135). The notice carries no data. */
  readonly sessionSaved: () => void
  /** Tells the other tabs a tag changed, so they read their tags again (D-103). The notice carries no tag data. */
  readonly tagsChanged: () => void
  /** Tells the other tabs a setting changed, so they read their settings again (D-114). The notice carries no data. */
  readonly settingsChanged: () => void
  /**
   * This tab is out of date (D-95): a newer version upgraded the database, or
   * the database is newer than this tab can open. For good, until a reload.
   * `runningTimer`: a timer is loaded and runs here. A tab in charge keeps a
   * running timer until Use here; any other tab, including one in charge
   * whose timer hasn't been loaded yet, lets go of its locks at once and
   * never takes the timer. Returns true if this tab stepped back that way, so
   * a load of the timer still queued must not run; false if it keeps a
   * running timer, or runs uncoordinated, where nothing changes.
   */
  readonly outOfDate: (runningTimer: boolean) => boolean
}

/** What the tabs say to each other. Anything else on the channel is ignored. */
type Message =
  /**
   * Use here, with the ID of this press, which the tab in charge repeats in
   * its answer, and the asking tab's database version (D-95).
   */
  | { readonly type: 'use_here'; readonly request: string; readonly version: number }
  /** The tab in charge has handed over for that request: with what it couldn't save, or null if nothing there is unsaved (D-89, D-172). */
  | { readonly type: 'handover'; readonly request: string; readonly state: HandedOver | null }
  /** The tab in charge turned that request away: the asking tab's version is older, so it must reload (D-95). */
  | { readonly type: 'reload'; readonly request: string }
  /** The tab in charge saved a session (D-82). */
  | { readonly type: 'session_saved' }
  /** A tab changed a tag (D-103). Deliberately empty: each tab reads the tags from the database itself. */
  | { readonly type: 'tags_changed' }
  /** A tab changed a setting (D-114). Deliberately empty, like the tags notice. */
  | { readonly type: 'settings_changed' }

/** A lock this tab holds. */
interface Held {
  readonly release: () => void
  /** Settles once the lock has actually been let go. */
  readonly released: Promise<void>
}

/**
 * Requests a lock and resolves once it is granted (or with null, for
 * ifAvailable, if another tab has it). The lock is held until `release`.
 * Rejects if the request is aborted before it is granted.
 */
function requestLock(locks: TabLocks, name: string, options: LockOptions): Promise<Held | null> {
  return new Promise<Held | null>((resolve, reject) => {
    let release = (): void => undefined
    const holding = new Promise<void>((done) => {
      release = done
    })
    const released: Promise<void> = locks
      .request(name, options, (lock) => {
        if (lock === null) {
          resolve(null)
          return undefined
        }
        resolve({ release, released })
        return holding
      })
      .then(
        () => undefined,
        (error: unknown) => reject(error),
      )
  })
}

/** Was the request only stopped (an AbortError)? The browser didn't refuse the lock then: another tab may have it. */
function wasStopped(error: unknown): boolean {
  return typeof error === 'object' && error !== null && 'name' in error && error.name === 'AbortError'
}

type Fields = Readonly<Record<string, unknown>>

function fieldsOf(data: unknown): Fields | null {
  return typeof data === 'object' && data !== null && !Array.isArray(data) ? (data as Fields) : null
}

/** A database version as a request may carry it: a whole number from 1. */
function isDatabaseVersion(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 1
}

/** A message from another Logbook tab, or null for one that is unknown or malformed. Only its own fields are read. */
function readMessage(data: unknown): Message | null {
  const fields = fieldsOf(data)
  if (fields === null) {
    return null
  }
  const field = (name: string): unknown => (Object.hasOwn(fields, name) ? fields[name] : undefined)
  const type = field('type')
  const request = field('request')
  // Nothing else in these is read: whatever else a message holds is ignored.
  if (type === 'session_saved' || type === 'tags_changed' || type === 'settings_changed') {
    return { type }
  }
  if (typeof request !== 'string') {
    return null
  }
  if (type === 'use_here') {
    // An 8a tab sends no version; any other version must be a whole number from 1 (D-95).
    const version = Object.hasOwn(fields, 'version') ? fields.version : UNVERSIONED_REQUEST_VERSION
    return isDatabaseVersion(version) ? { type, request, version } : null
  }
  if (type === 'reload') {
    return { type, request }
  }
  if (type !== 'handover') {
    return null
  }
  const state = field('state')
  if (state === null) {
    return { type, request, state }
  }
  const handed = fieldsOf(state)
  const sessions = handed !== null && Object.hasOwn(handed, 'sessions') ? handed.sessions : undefined
  // A 7b tab sends no presets; any other tab sends a list.
  const presets = handed !== null && Object.hasOwn(handed, 'presets') ? handed.presets : []
  // A tab from before slice R6a sends none of these, one from before R6b no names, and any other only what it has (D-178, D-179).
  const notes = handed !== null && Object.hasOwn(handed, 'notes') ? handed.notes : undefined
  const written = handed !== null && Object.hasOwn(handed, 'written') ? handed.written : undefined
  const changed = handed !== null && Object.hasOwn(handed, 'changed') ? handed.changed : undefined
  if (
    handed === null ||
    !Object.hasOwn(handed, 'timer') ||
    !Array.isArray(sessions) ||
    !Array.isArray(presets) ||
    !(notes === undefined || Array.isArray(notes)) ||
    !(written === undefined || Array.isArray(written)) ||
    !(changed === undefined || Array.isArray(changed))
  ) {
    return null
  }
  // Only a tab that never read the stored timer sends this; one from before slice R1 never does (D-172).
  const moment = Object.hasOwn(handed, 'firstStartedAt') ? { firstStartedAt: handed.firstStartedAt } : {}
  return {
    type,
    request,
    state: {
      timer: handed.timer,
      sessions: sessions as readonly unknown[],
      presets: presets as readonly unknown[],
      ...(notes === undefined ? {} : { notes: notes as readonly unknown[] }),
      ...(written === undefined ? {} : { written: written as readonly unknown[] }),
      ...(changed === undefined ? {} : { changed: changed as readonly unknown[] }),
      ...moment,
    },
  }
}

function defaultAfter(ms: number, run: () => void): () => void {
  const timeout = setTimeout(run, ms)
  return () => clearTimeout(timeout)
}

export function createTabCoordinator(device: TabDevice, handlers: TabHandlers): TabCoordinator {
  const { locks } = device
  const after = device.after ?? defaultAfter
  let role: TabRole = 'starting'
  /** The current start() call, numbered; 0 while stopped. Callbacks from an earlier start do nothing. */
  let run = 0
  let runs = 0
  let timerLock: Held | null = null
  let handoverLock: Held | null = null
  /** The queued request for the timer lock, while waiting. */
  let waitingRequest: AbortController | null = null
  /** The queued request for the handover lock, after Use here. */
  let handoverRequest: AbortController | null = null
  let cancelAnswerWait: (() => void) | null = null
  /** The ID of this tab's Use here, from the moment it is asked until this tab takes the timer. */
  let request: string | null = null
  /** The hand-over message for `request`, once it has arrived. */
  let arrived: { readonly state: HandedOver | null } | null = null
  /** Holding the timer lock after Use here, waiting for the hand-over message (D-89). */
  let awaiting: { readonly held: Held; readonly cancel: () => void } | null = null
  let channel: TabChannel | undefined
  /** Settles once an earlier start's locks are let go, so the next start doesn't find its own lock still held. */
  let letGo: Promise<void> = Promise.resolve()
  /** A newer version runs in another tab (D-95). Never cleared: only a reload brings this tab up to date. */
  let outOfDate = false

  function setRole(next: TabRole): void {
    if (next !== role) {
      role = next
      handlers.onRole(next)
    }
  }

  function post(message: Message): void {
    channel?.postMessage(message)
  }

  function stopAnswerWait(): void {
    cancelAnswerWait?.()
    cancelAnswerWait = null
  }

  function stopMessageWait(): void {
    awaiting?.cancel()
    awaiting = null
  }

  /**
   * This tab is out of date and doesn't run the timer (D-95): it stops every
   * wait, lets go of every lock it holds or has asked for, drops any
   * hand-over under way, and never asks again.
   */
  function stepBack(): void {
    stopAnswerWait()
    stopMessageWait()
    waitingRequest?.abort()
    waitingRequest = null
    handoverRequest?.abort()
    handoverRequest = null
    timerLock?.release()
    timerLock = null
    handoverLock?.release()
    handoverLock = null
    request = null
    arrived = null
    setRole('out_of_date')
  }

  function takeCharge(held: Held, handedOver: HandedOver | null): void {
    if (outOfDate) {
      // Granted as this tab found out: it never takes the timer (D-95).
      held.release()
      stepBack()
      return
    }
    timerLock = held
    stopAnswerWait()
    stopMessageWait()
    request = null
    arrived = null
    handoverRequest?.abort()
    handoverRequest = null
    handoverLock?.release()
    handoverLock = null
    setRole('in_charge')
    handlers.takeCharge(handedOver)
  }

  /**
   * This tab pressed Use here and now has the lock: take the timer with the
   * hand-over message, waiting for it if it hasn't arrived yet (D-89). If it
   * doesn't come (the tab in charge crashed before sending it), read the
   * stored record after about 3 seconds.
   */
  function takeChargeWithMessage(held: Held): void {
    if (arrived !== null) {
      takeCharge(held, arrived.state)
      return
    }
    timerLock = held
    stopAnswerWait()
    setRole('asking')
    const cancel = after(MESSAGE_WAIT_MS, () => {
      if (awaiting?.held === held) {
        awaiting = null
        takeCharge(held, null)
      }
    })
    awaiting = { held, cancel }
  }

  /** Queues for the timer lock, so this tab takes over when the tab in charge hands over, closes or crashes. */
  function queue(locks: TabLocks, thisRun: number): void {
    if (outOfDate) {
      stepBack() // An out-of-date tab never waits for the timer (D-95).
      return
    }
    const controller = new AbortController()
    waitingRequest = controller
    requestLock(locks, TIMER_LOCK, { signal: controller.signal }).then(
      (held) => {
        if (held !== null) {
          void granted(locks, held, thisRun)
        }
      },
      () => undefined, // Aborted, as this start was stopped, or refused now though not at first: this tab still waits (D-88).
    )
  }

  async function granted(locks: TabLocks, held: Held, thisRun: number): Promise<void> {
    if (thisRun !== run) {
      held.release()
      return
    }
    waitingRequest = null
    if (outOfDate) {
      // The lock came as the request was aborted: let it go to a tab that can use it (D-95).
      held.release()
      stepBack()
      return
    }
    if (handoverLock !== null) {
      // This tab pressed Use here: the tab that had the timer sends a hand-over message.
      takeChargeWithMessage(held)
      return
    }
    // Another tab's Use here may be under way: if so, that tab gets the timer.
    const gate = await requestLock(locks, HANDOVER_LOCK, { ifAvailable: true }).catch(() => null)
    if (thisRun !== run) {
      gate?.release()
      held.release()
      return
    }
    if (gate === null) {
      held.release()
      queue(locks, thisRun)
      return
    }
    gate.release()
    takeCharge(held, null)
  }

  async function begin(locks: TabLocks, thisRun: number): Promise<void> {
    await letGo
    if (thisRun !== run || outOfDate) {
      return
    }
    let refused = false
    const held = await requestLock(locks, TIMER_LOCK, { ifAvailable: true }).catch((error: unknown) => {
      refused = !wasStopped(error)
      return null
    })
    if (thisRun !== run || outOfDate) {
      held?.release()
      return
    }
    if (refused) {
      // No tab can have it, so this one runs the timer without the one-tab rule, as with no locks at all (D-88).
      setRole('uncoordinated')
      handlers.takeCharge(null)
      return
    }
    if (held !== null) {
      takeCharge(held, null)
    } else {
      setRole('waiting')
      queue(locks, thisRun)
    }
  }

  function handOver(locks: TabLocks, thisRun: number, forRequest: string): void {
    setRole('handing_over')
    handlers
      .handOver()
      .catch(() => null)
      .then((state) => {
        if (thisRun !== run) {
          return
        }
        // Sent before the lock is let go, though the asking tab may still get the lock first (D-89).
        post({ type: 'handover', request: forRequest, state })
        timerLock?.release()
        timerLock = null
        if (outOfDate) {
          stepBack() // It kept the timer only to hand it over (D-95): it doesn't wait for it again.
          return
        }
        setRole('waiting')
        queue(locks, thisRun)
      })
  }

  function onMessage(event: MessageEvent, thisRun: number): void {
    if (thisRun !== run) {
      return
    }
    const message = readMessage(event.data)
    if (message === null) {
      return
    }
    switch (message.type) {
      case 'use_here':
        if (role !== 'in_charge' || locks === undefined) {
          return
        }
        if (message.version < device.databaseVersion) {
          // Older code can't read what this tab would hand over: it is told to reload, and this tab keeps the timer (D-95).
          post({ type: 'reload', request: message.request })
          return
        }
        handOver(locks, thisRun, message.request)
        return
      case 'reload':
        // Only the tab whose Use here was turned away, while it is still asking.
        if (message.request === request && (role === 'asking' || role === 'no_answer')) {
          outOfDate = true
          stepBack()
        }
        return
      case 'handover':
        // Only the tab whose Use here this answers uses it, and only once.
        if (message.request === request && arrived === null) {
          arrived = { state: message.state }
          if (awaiting !== null) {
            takeCharge(awaiting.held, message.state)
          }
        }
        return
      case 'session_saved':
        handlers.sessionSavedElsewhere()
        return
      case 'tags_changed':
        handlers.tagsChangedElsewhere()
        return
      case 'settings_changed':
        handlers.settingsChangedElsewhere()
        return
    }
  }

  function stop(thisRun: number): void {
    if (thisRun !== run) {
      return
    }
    run = 0
    const releases = [timerLock?.released, handoverLock?.released].filter((released) => released !== undefined)
    timerLock?.release()
    handoverLock?.release()
    timerLock = null
    handoverLock = null
    waitingRequest?.abort()
    handoverRequest?.abort()
    waitingRequest = null
    handoverRequest = null
    stopAnswerWait()
    stopMessageWait()
    request = null
    arrived = null
    if (channel !== undefined) {
      channel.onmessage = null
      channel.close()
      channel = undefined
    }
    letGo = Promise.all(releases).then(() => undefined)
    setRole('starting')
  }

  return {
    role: () => role,
    start: () => {
      const thisRun = ++runs
      run = thisRun
      channel = device.openChannel()
      if (channel !== undefined) {
        channel.onmessage = (event) => onMessage(event, thisRun)
      }
      if (locks === undefined) {
        setRole('uncoordinated')
        handlers.takeCharge(null)
      } else if (outOfDate) {
        setRole('out_of_date') // Started again (React's development mode) after finding out: still never takes the timer.
      } else {
        setRole('starting')
        void begin(locks, thisRun)
      }
      return () => stop(thisRun)
    },
    askForTimer: () => {
      if (locks === undefined || (role !== 'waiting' && role !== 'no_answer')) {
        return
      }
      const thisRun = run
      setRole('asking')
      stopAnswerWait()
      cancelAnswerWait = after(ANSWER_TIMEOUT_MS, () => {
        cancelAnswerWait = null
        if (thisRun === run && role === 'asking') {
          setRole('no_answer')
        }
      })
      if (handoverLock !== null && request !== null) {
        post({ type: 'use_here', request, version: device.databaseVersion }) // Asked before and still holding the handover lock: ask again.
        return
      }
      if (handoverRequest !== null) {
        return // Still waiting for the handover lock; the request goes out once it is granted.
      }
      const controller = new AbortController()
      handoverRequest = controller
      requestLock(locks, HANDOVER_LOCK, { signal: controller.signal }).then(
        (gate) => {
          if (gate === null) {
            return
          }
          if (thisRun !== run || handoverRequest !== controller) {
            gate.release()
            return
          }
          handoverRequest = null
          handoverLock = gate
          request = crypto.randomUUID()
          post({ type: 'use_here', request, version: device.databaseVersion })
        },
        () => undefined, // Aborted: this tab took charge, was stopped, or is out of date.
      )
    },
    sessionSaved: () => post({ type: 'session_saved' }),
    tagsChanged: () => post({ type: 'tags_changed' }),
    settingsChanged: () => post({ type: 'settings_changed' }),
    outOfDate: (runningTimer) => {
      outOfDate = true
      if (locks === undefined || role === 'uncoordinated' || run === 0) {
        return false // Uncoordinated, it runs the timer as before (D-88); stopped, it steps back when started again.
      }
      if (role === 'handing_over' || (role === 'in_charge' && runningTimer)) {
        return false // Keeps the running timer until Use here (D-85, D-89), then steps back.
      }
      stepBack()
      return true
    },
  }
}
