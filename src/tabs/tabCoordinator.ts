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
 * - If the tab in charge couldn't save its timer (it stepped aside for a newer
 *   database version, say), its hand-over message carries the timer and the
 *   sessions it couldn't save instead (D-89); otherwise it carries nothing,
 *   and the stored record is read. A message and a lock grant can arrive in
 *   either order, so the tab that pressed Use here, once it has the lock,
 *   waits for the message (about 3 seconds at most, for a tab that crashed
 *   before sending it) before it takes the timer. Each Use here has its own
 *   ID, which the hand-over message repeats, so no other tab uses it.
 * - Locks are granted in the order they were asked for, so with three tabs
 *   the lock could reach a tab other than the one that pressed Use here. The
 *   tab that pressed it first holds a second lock, the handover lock, until
 *   it has the timer; any other tab that gets the timer lock meanwhile lets
 *   it go again and queues behind it.
 * - Where the browser has no Web Locks (an insecure context, such as the dev
 *   server opened from a phone over plain HTTP), the tab runs the timer
 *   without coordination (D-88).
 * - The tab in charge tells the others when it saves a session, so their
 *   Today's total follows (D-82).
 */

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
 * - `starting`: asking for the lock.
 * - `in_charge`: this tab runs the timer.
 * - `handing_over`: another tab pressed Use here; stopping and saving the timer before letting go.
 * - `waiting`: another tab runs the timer.
 * - `asking`: Use here was pressed here; waiting for the tab in charge to hand over, and then for its hand-over message.
 * - `no_answer`: the tab in charge didn't hand over within about 3 seconds.
 * - `uncoordinated`: no Web Locks, so this tab runs the timer without the one-tab rule.
 */
export type TabRole = 'starting' | 'in_charge' | 'handing_over' | 'waiting' | 'asking' | 'no_answer' | 'uncoordinated'

/** The words of the notice in a tab that doesn't run the timer (D-81). */
export const TAB_WORDS = {
  elsewhere: 'Logbook is open in another tab',
  useHere: 'Use here',
  noAnswer: "That tab isn't responding. Close it to use the timer here.",
} as const

/** Does this tab show the timer, or a notice that another tab has it? */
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
}

/**
 * What a tab in charge that couldn't save its timer at Use here sends in its
 * hand-over message instead (D-89): the timer in its stored format, with its
 * format version (D-87), the finished sessions it still holds unsaved, and
 * the presets it changed since its last save (D-93; a 7b tab sends none).
 * Untrusted on arrival: the tab taking over checks them all before use.
 */
export interface HandedOver {
  readonly timer: unknown
  readonly sessions: readonly unknown[]
  readonly presets: readonly unknown[]
}

/** What the coordinator asks of the rest of the app. */
export interface TabHandlers {
  /**
   * This tab now runs the timer. With `handedOver`, the tab that had it
   * couldn't save it and sent it instead (D-89); with null, read the saved
   * one (D-88).
   */
  readonly takeCharge: (handedOver: HandedOver | null) => void
  /**
   * Another tab pressed Use here: stop the timer here and save it. Settles
   * with null once it is saved, or with what to send instead if it couldn't
   * be (D-89). The hand-over message goes out, and the lock is released, once
   * this settles; if it fails, the message carries nothing.
   */
  readonly handOver: () => Promise<HandedOver | null>
  /** The tab in charge saved a session. */
  readonly sessionSavedElsewhere: () => void
  /** The role changed. */
  readonly onRole: (role: TabRole) => void
}

export interface TabCoordinator {
  readonly role: () => TabRole
  /** Asks for the lock and starts listening. Returns what stops it all and lets the lock go. */
  readonly start: () => () => void
  /** Use here: asks the tab in charge to hand the timer over (D-81). Only while waiting. */
  readonly askForTimer: () => void
  /** Tells the other tabs a session was saved, so they read Today's total again. */
  readonly sessionSaved: () => void
}

/** What the tabs say to each other. Anything else on the channel is ignored. */
type Message =
  /** Use here, with the ID of this press: the tab in charge repeats it in its hand-over message. */
  | { readonly type: 'use_here'; readonly request: string }
  /** The tab in charge has handed over for that request: with what it couldn't save, or null if it saved it all (D-89). */
  | { readonly type: 'handover'; readonly request: string; readonly state: HandedOver | null }
  /** The tab in charge saved a session (D-82). */
  | { readonly type: 'session_saved' }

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

type Fields = Readonly<Record<string, unknown>>

function fieldsOf(data: unknown): Fields | null {
  return typeof data === 'object' && data !== null && !Array.isArray(data) ? (data as Fields) : null
}

/** A message from another Logbook tab, or null for one that is unknown or malformed. Only its own fields are read. */
function readMessage(data: unknown): Message | null {
  const fields = fieldsOf(data)
  const field = (name: string): unknown => (fields !== null && Object.hasOwn(fields, name) ? fields[name] : undefined)
  const type = field('type')
  const request = field('request')
  if (type === 'session_saved') {
    return { type }
  }
  if (typeof request !== 'string') {
    return null
  }
  if (type === 'use_here') {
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
  if (handed === null || !Object.hasOwn(handed, 'timer') || !Array.isArray(sessions) || !Array.isArray(presets)) {
    return null
  }
  return {
    type,
    request,
    state: { timer: handed.timer, sessions: sessions as readonly unknown[], presets: presets as readonly unknown[] },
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

  function takeCharge(held: Held, handedOver: HandedOver | null): void {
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
    const controller = new AbortController()
    waitingRequest = controller
    requestLock(locks, TIMER_LOCK, { signal: controller.signal }).then(
      (held) => {
        if (held !== null) {
          void granted(locks, held, thisRun)
        }
      },
      () => undefined, // Aborted: this start was stopped.
    )
  }

  async function granted(locks: TabLocks, held: Held, thisRun: number): Promise<void> {
    if (thisRun !== run) {
      held.release()
      return
    }
    waitingRequest = null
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
    if (thisRun !== run) {
      return
    }
    const held = await requestLock(locks, TIMER_LOCK, { ifAvailable: true }).catch(() => null)
    if (thisRun !== run) {
      held?.release()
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
        if (role === 'in_charge' && locks !== undefined) {
          handOver(locks, thisRun, message.request)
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
        post({ type: 'use_here', request }) // Asked before and still holding the handover lock: ask again.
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
          post({ type: 'use_here', request })
        },
        () => undefined, // Aborted: this tab took charge or was stopped.
      )
    },
    sessionSaved: () => post({ type: 'session_saved' }),
  }
}
