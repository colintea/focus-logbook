/**
 * For tests only (the app never imports it): navigator.locks,
 * BroadcastChannel and setTimeout as several tabs on one device see them, in
 * memory.
 *
 * FakeLocks follows the Web Locks rules the coordinator relies on, for
 * exclusive locks: requests for a name are granted in the order they were
 * made; `ifAvailable` gets null at once unless the lock is free with nobody
 * queued; a lock is held until the callback's promise settles; an aborted
 * request leaves the queue; `steal` takes a held lock away from its holder,
 * and, as in browsers, can't be combined with `ifAvailable` or `signal`.
 * When a tab closes or crashes, its locks are let go and its queued requests
 * dropped. It also records every request, so a test can check that the lock
 * is never taken by force.
 */

import type { TabChannel, TabLocks } from '../tabs/tabCoordinator.ts'

interface PendingRequest {
  readonly tab: string
  readonly name: string
  readonly callback: (lock: Lock | null) => Promise<void> | undefined
  readonly resolve: (value: unknown) => void
  readonly reject: (error: unknown) => void
}

const abortError = (): DOMException => new DOMException('The request was aborted.', 'AbortError')

export class FakeLocks {
  /** Every request made, in order: which tab, which lock, and its options. */
  readonly requests: { readonly tab: string; readonly name: string; readonly options: LockOptions }[] = []
  private readonly held = new Map<string, PendingRequest>()
  private readonly queues = new Map<string, PendingRequest[]>()
  /** Tabs that have closed: their callbacks never run again. */
  private readonly closed = new Set<string>()

  /** navigator.locks as one tab sees it. */
  forTab(tab: string): TabLocks {
    return { request: (name, options, callback) => this.request(tab, name, options, callback) }
  }

  /** The tab holding a lock, if any. */
  holder(name: string): string | undefined {
    return this.held.get(name)?.tab
  }

  /** The tabs queued for a lock, in order. */
  queued(name: string): string[] {
    return (this.queues.get(name) ?? []).map((request) => request.tab)
  }

  /** The browser closes a tab, or it crashes: its locks are let go and its queued requests dropped. */
  closeTab(tab: string): void {
    this.closed.add(tab)
    for (const [name, queue] of this.queues) {
      this.queues.set(
        name,
        queue.filter((request) => request.tab !== tab),
      )
    }
    for (const [name, holder] of [...this.held]) {
      if (holder.tab === tab) {
        this.held.delete(name)
        this.grantNext(name)
      }
    }
  }

  private request(
    tab: string,
    name: string,
    options: LockOptions,
    callback: (lock: Lock | null) => Promise<void> | undefined,
  ): Promise<unknown> {
    this.requests.push({ tab, name, options: { ...options } })
    return new Promise((resolve, reject) => {
      const request: PendingRequest = { tab, name, callback, resolve, reject }
      if (options.steal === true && (options.ifAvailable === true || options.signal !== undefined)) {
        reject(new DOMException('steal cannot be combined with ifAvailable or signal.', 'NotSupportedError'))
        return
      }
      if (options.signal?.aborted === true) {
        reject(abortError())
        return
      }
      if (options.steal === true) {
        const current = this.held.get(name)
        if (current !== undefined) {
          this.held.delete(name)
          current.reject(abortError())
        }
        this.grant(request)
        return
      }
      const queue = this.queues.get(name) ?? []
      this.queues.set(name, queue)
      if (options.ifAvailable === true && (this.held.has(name) || queue.length > 0)) {
        queueMicrotask(() => this.run(request, null))
        return
      }
      queue.push(request)
      options.signal?.addEventListener(
        'abort',
        () => {
          // The queue as it is now: closing a tab replaces it.
          const current = this.queues.get(name) ?? []
          const index = current.indexOf(request)
          if (index !== -1) {
            current.splice(index, 1)
            reject(abortError())
          }
        },
        { once: true },
      )
      this.grantNext(name)
    })
  }

  private grantNext(name: string): void {
    if (this.held.has(name)) {
      return
    }
    const next = this.queues.get(name)?.shift()
    if (next !== undefined) {
      this.grant(next)
    }
  }

  private grant(request: PendingRequest): void {
    this.held.set(request.name, request)
    queueMicrotask(() => this.run(request, { name: request.name, mode: 'exclusive' }))
  }

  /** Runs the callback; a granted lock is held until its promise settles. */
  private run(request: PendingRequest, lock: Lock | null): void {
    if (this.closed.has(request.tab)) {
      return
    }
    let result: Promise<unknown>
    try {
      result = Promise.resolve(request.callback(lock))
    } catch (error) {
      result = Promise.reject(error)
    }
    const letGo = (): void => {
      if (this.held.get(request.name) === request) {
        this.held.delete(request.name)
        this.grantNext(request.name)
      }
    }
    result.then(
      (value) => {
        letGo()
        request.resolve(value)
      },
      (error: unknown) => {
        letGo()
        request.reject(error)
      },
    )
  }
}

class FakeChannel implements TabChannel {
  onmessage: ((event: MessageEvent) => void) | null = null
  private readonly bus: FakeChannels
  readonly tab: string

  constructor(bus: FakeChannels, tab: string) {
    this.bus = bus
    this.tab = tab
  }

  postMessage(message: unknown): void {
    this.bus.deliver(this, message)
  }

  close(): void {
    this.bus.remove(this)
  }
}

/**
 * BroadcastChannel between tabs: a message goes to every other open channel,
 * never back to its sender, as a copy, in a later task. A frozen tab hears
 * nothing; a closed tab's channels are gone. A test can hold back what one
 * tab sends, to have it arrive later than usual.
 */
export class FakeChannels {
  private readonly open = new Set<FakeChannel>()
  private readonly frozen = new Set<string>()
  /** Messages held back, by the tab that sent them. */
  private readonly holding = new Map<string, { readonly from: FakeChannel; readonly message: unknown }[]>()
  /** Every message posted, in order, with the tab that posted it. */
  readonly posted: { readonly tab: string; readonly message: unknown }[] = []

  /** openChannel for one tab. */
  forTab(tab: string): () => TabChannel {
    return () => {
      const channel = new FakeChannel(this, tab)
      this.open.add(channel)
      return channel
    }
  }

  /** The tab stops answering (its page is frozen): messages to it are lost. */
  freeze(tab: string): void {
    this.frozen.add(tab)
  }

  /** What the tab sends from now on waits, undelivered, until `release`: a message slower than a lock grant. */
  hold(tab: string): void {
    this.holding.set(tab, this.holding.get(tab) ?? [])
  }

  /** Sends what the tab sent while held, in order, and stops holding it back. */
  release(tab: string): void {
    const held = this.holding.get(tab) ?? []
    this.holding.delete(tab)
    for (const { from, message } of held) {
      this.send(from, message)
    }
  }

  closeTab(tab: string): void {
    for (const channel of [...this.open]) {
      if (channel.tab === tab) {
        this.open.delete(channel)
      }
    }
  }

  /** @internal */
  deliver(from: FakeChannel, message: unknown): void {
    this.posted.push({ tab: from.tab, message })
    const held = this.holding.get(from.tab)
    if (held !== undefined) {
      held.push({ from, message: structuredClone(message) })
      return
    }
    this.send(from, message)
  }

  private send(from: FakeChannel, message: unknown): void {
    for (const channel of this.open) {
      if (channel !== from && !this.frozen.has(channel.tab)) {
        const data: unknown = structuredClone(message)
        setTimeout(() => {
          if (this.open.has(channel)) {
            channel.onmessage?.(new MessageEvent('message', { data }))
          }
        }, 0)
      }
    }
  }

  /** @internal */
  remove(channel: FakeChannel): void {
    this.open.delete(channel)
  }
}

/** setTimeout on a clock the test moves: TabDevice's `after`. */
export class FakeTimeouts {
  private now = 0
  private readonly pending = new Set<{ readonly at: number; readonly run: () => void }>()

  readonly after = (ms: number, run: () => void): (() => void) => {
    const timeout = { at: this.now + ms, run }
    this.pending.add(timeout)
    return () => {
      this.pending.delete(timeout)
    }
  }

  /** Moves the clock on, running every timeout that is due, in order. */
  advance(ms: number): void {
    this.now += ms
    const due = [...this.pending].filter((timeout) => timeout.at <= this.now).sort((a, b) => a.at - b.at)
    for (const timeout of due) {
      if (this.pending.delete(timeout)) {
        timeout.run()
      }
    }
  }
}
