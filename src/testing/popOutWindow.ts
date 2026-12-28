/**
 * For tests only (the app never imports it): a stand-in for the pop-out's
 * window, which a page may resize once for each click or key press, as Chrome
 * does it, and for the card in it, which opens and closes its notes and names.
 */

import { popOutSizer, type SizedWindow } from '../popout/popOutSizer.ts'
import { TALL_FROM } from '../timer/popOutSize.ts'

/** A press counts for this long, unless a resize has used it. */
const PRESS_COUNTS_MS = 5000

/** With its frame, a page can't make a window lower than this. A drag can. */
const LEAST_HEIGHT = 100

export interface FakeWindowOptions {
  readonly width?: number
  readonly height?: number
  /** The strip with the address, over the page. */
  readonly frame?: number
  /** Each resize lands this much larger than asked, both ways: Chrome on Windows is 1 to 2 px off. */
  readonly landsOff?: number
  /** The browser applies a resize this much later; null: at once, before resizeTo returns. */
  readonly landsAfter?: number | null
  /** The highest the page can get. */
  readonly maxHeight?: number
  /** It refuses every resize; `missing`: there is no resizeTo; `ignores`: it does nothing, without a word. */
  readonly refuses?: 'throws' | 'missing' | 'ignores' | null
}

type Listener = (event: Event) => void

/** A window on a clock the test moves. */
export class FakePopOutWindow implements SizedWindow {
  now = 0
  outerWidth: number
  outerHeight: number
  /** Every size that was asked for and allowed. */
  readonly asked: [number, number][] = []
  /** How often it was asked with no press to do it with. */
  refused = 0
  readonly resizeTo?: (width: number, height: number) => void
  private pressedAt = -Infinity
  private readonly options: Required<FakeWindowOptions>
  private readonly listeners = new Map<string, Set<Listener>>()
  private readonly timeouts = new Map<number, { readonly at: number; readonly handler: () => void }>()
  private nextId = 1

  constructor(options: FakeWindowOptions = {}) {
    this.options = { width: 380, height: 110, frame: 32, landsOff: 2, landsAfter: 16, maxHeight: Infinity, refuses: null, ...options }
    this.outerWidth = this.options.width
    this.outerHeight = this.options.height + this.options.frame
    if (this.options.refuses !== 'missing') {
      this.resizeTo = (width, height) => this.resize(width, height)
    }
  }

  get innerHeight(): number {
    return this.outerHeight - this.options.frame
  }

  /** The lowest a page can make it. */
  get leastHeight(): number {
    return LEAST_HEIGHT - this.options.frame
  }

  /** A click or a key press: it allows one resize. */
  press(): void {
    this.pressedAt = this.now
  }

  private resize(width: number, height: number): void {
    const { refuses, landsOff, landsAfter, maxHeight, frame } = this.options
    if (refuses === 'throws' || this.now - this.pressedAt > PRESS_COUNTS_MS) {
      this.refused += 1
      throw new DOMException('Resize requires transient activation.', 'NotAllowedError')
    }
    this.pressedAt = -Infinity
    this.asked.push([width, height - frame])
    if (refuses === 'ignores') {
      return
    }
    const land = (): void => this.set(width + landsOff, Math.min(maxHeight, Math.max(LEAST_HEIGHT, height) - frame + landsOff))
    if (landsAfter === null) {
      land()
    } else {
      this.setTimeout(land, landsAfter)
    }
  }

  private set(width: number, height: number): void {
    this.outerWidth = width
    this.outerHeight = height + this.options.frame
    this.fire('resize', {})
  }

  /** You drag it to another size, in a few steps. */
  drag(width: number, height: number): void {
    const from = { width: this.outerWidth, height: this.innerHeight }
    for (const part of [0.4, 0.8, 1]) {
      this.set(Math.round(from.width + part * (width - from.width)), Math.round(from.height + part * (height - from.height)))
    }
  }

  fire(type: string, event: object): void {
    for (const listener of [...(this.listeners.get(type) ?? [])]) {
      listener({ type, ...event } as Event)
    }
  }

  addEventListener(type: string, listener: Listener): void {
    this.listeners.set(type, (this.listeners.get(type) ?? new Set()).add(listener))
  }

  removeEventListener(type: string, listener: Listener): void {
    this.listeners.get(type)?.delete(listener)
  }

  listening(): number {
    return [...this.listeners.values()].reduce((count, those) => count + those.size, 0)
  }

  setTimeout(handler: () => void, ms: number): number {
    this.timeouts.set(this.nextId, { at: this.now + ms, handler })
    return this.nextId++
  }

  clearTimeout(id: number): void {
    this.timeouts.delete(id)
  }

  /** So many ms go by, and every timeout that is due runs in its turn. */
  pass(ms: number): void {
    const until = this.now + ms
    for (;;) {
      const due = [...this.timeouts].filter(([, { at }]) => at <= until).sort(([idA, a], [idB, b]) => a.at - b.at || idA - idB)[0]
      if (due === undefined) {
        break
      }
      const [id, { at, handler }] = due
      this.timeouts.delete(id)
      this.now = Math.max(this.now, at)
      handler()
    }
    this.now = until
  }
}

export type Out = 'notes' | 'names' | null

/** A note of so many lines: 22.5 px each, 26 px of padding, and never less than 104 px. */
export const noteHeight = (lines: number): number => Math.max(104, lines * 22.5 + 26)

/** So many rows of names: 36 px each, 2 px apart, 8 px above them and 9 below. */
export const namesHeight = (rows: number): number => 8 + rows * 36 + (rows - 1) * 2 + 9

/** The card in that window, as TimerScreen and PopOutLayout run it: what is open, and the presses that change it. */
export class FakePopOut {
  readonly window: FakePopOutWindow
  readonly sizer: ReturnType<typeof popOutSizer>
  /** The window closes, and the card in it goes. */
  readonly close: () => void
  out: Out = null
  lines = 3
  rows = 1
  /** Every layout there was, in turn, with the window's height then: what a frame would show. */
  readonly frames: { readonly tall: boolean; readonly height: number; readonly out: Out }[] = []

  constructor(options: FakeWindowOptions = {}, slideMs: () => number = () => 400) {
    this.window = new FakePopOutWindow(options)
    this.sizer = popOutSizer(this.window, slideMs)
    this.close = this.sizer.subscribe(() => this.look())
    this.window.addEventListener('resize', () => this.look())
  }

  get size(): [number, number] {
    return [this.window.outerWidth, this.window.innerHeight]
  }

  /** The tall layout shows. */
  get isTall(): boolean {
    return this.out === null && this.sizer.getSnapshot().atRest && this.window.innerHeight >= TALL_FROM
  }

  private look(): void {
    this.frames.push({ tall: this.isTall, height: this.window.innerHeight, out: this.out })
  }

  /** The card's own height with both rows: it depends on how large its clock is. */
  private cardHeight(): number {
    const { atRest, ownHeight } = this.sizer.getSnapshot()
    const height = atRest ? this.window.innerHeight : ownHeight
    const clock = Math.min(Math.min(64, Math.max(36, 0.095 * this.window.outerWidth)), Math.max(36, (height - 70) / 1.1))
    return 12 + clock * 1.1 + 6 + 36 + 12 + 4
  }

  /** What is open next, as after React has drawn it. */
  show(next: Out): void {
    if (next === this.out) {
      return
    }
    const card = this.cardHeight()
    this.out = next
    if (next === null) {
      this.sizer.closed()
    } else {
      this.sizer.opened({ card, paper: next === 'notes' ? noteHeight(this.lines) : namesHeight(this.rows) })
    }
    this.look()
  }

  /** A key: N and E open and close, Esc closes, any other does nothing here. `on`: what has focus. */
  key(key: 'n' | 'e' | 'Escape' | 'x' | 'Enter' | ' ', on: 'page' | 'button' | 'field' = 'page'): void {
    if (key !== 'Escape') {
      this.window.press() // Browsers don't count Esc.
    }
    const target = { page: { tagName: 'BODY' }, button: { tagName: 'BUTTON' }, field: { tagName: 'TEXTAREA' } }[on]
    this.window.fire('keydown', { key, target })
    if (on !== 'field') {
      if (key === 'Escape') {
        this.show(null)
      } else if (key === 'n') {
        this.show(this.out === 'notes' ? null : 'notes')
      } else if (key === 'e') {
        this.show(this.out === 'names' ? null : 'names')
      }
    }
    this.window.pass(1)
  }

  /** A click: on nothing, on the Notes button, on the preset's name, or on one of the names, which closes them. */
  click(on: 'nothing' | 'notes' | 'preset' | 'name' = 'nothing'): void {
    this.window.press()
    this.clickOnly(on)
  }

  /** The click that Space on a button ends in, with nothing new pressed. */
  clickOnly(on: 'nothing' | 'notes' | 'preset' | 'name'): void {
    this.window.fire('click', { target: { tagName: 'BUTTON' } })
    if (on === 'notes') {
      this.show(this.out === 'notes' ? null : 'notes')
    } else if (on === 'preset') {
      this.show(this.out === 'names' ? null : 'names')
    } else if (on === 'name') {
      this.show(null)
    }
    this.window.pass(1)
  }

  pass(ms: number): void {
    this.window.pass(ms)
  }
}
