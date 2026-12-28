/**
 * For tests only (the app never imports it): what the main window reads out
 * about the timer and about trouble, region by region, as the shell drives
 * them (timerSays.ts, troubleLine.ts), on whichever page the test is.
 */

import { statusRegionNext, statusRegionSaid, statusRegionStart } from '../components/statusRegion.ts'
import type { ShownPage } from '../shell/pages.ts'
import { type Said, type SaidEvent, saidAtStart, saidStep, timerSays } from '../shell/timerSays.ts'
import { isPauseEndLine, NOTHING_SLOW, troubleLine } from '../shell/troubleLine.ts'
import { timerPagePhase } from '../storage/sessionLog.ts'
import type { Tab } from './logHarness.ts'

/** Everything a status region says, in order: a change to new words, and the same words once it has been empty. */
export class Region {
  readonly #said: string[] = []
  #region = statusRegionStart({ text: '', count: 0 })

  show(text: string, count: number): void {
    const before = this.#region
    const next = statusRegionNext(before, { text, count })
    this.#region = statusRegionSaid(next)
    if (this.#region.text !== '' && (this.#region.text !== before.text || next.pending !== null)) {
      this.#said.push(this.#region.text)
    }
  }

  /** What it said since the last time this was asked. */
  heard(): string[] {
    return this.#said.splice(0)
  }
}

export interface Heard {
  readonly timer: string[]
  readonly trouble: string[]
}

export interface MainWindow {
  /** Another page opens: the regions stay. */
  readonly goTo: (page: ShownPage['kind']) => void
  readonly say: (text: string) => void
  /** LINE_WAIT_MS goes by: the time the timer's words about an hour on pause wait. */
  readonly waited: () => void
  readonly heard: () => Heard
}

/** A main window on a page, from before its timer was read. */
export function mainWindow({ timer, log }: Pick<Tab, 'timer' | 'log'>, page: ShownPage['kind'] = 'today'): MainWindow {
  const [timerRegion, troubleRegion] = [new Region(), new Region()]
  let on = page
  let seen = timer.getSnapshot()
  let said: Said = saidAtStart(seen)
  const show = (): void => {
    const snapshot = log.getSnapshot()
    const line = troubleLine(snapshot, on, timerPagePhase(snapshot, timer.getSnapshot().loaded), NOTHING_SLOW)
    if (isPauseEndLine(snapshot, line)) {
      said = saidStep(said, { type: 'line_shows' })
    }
    timerRegion.show(said.text, said.count)
    troubleRegion.show(line?.text ?? '', 0)
  }
  const take = (event: SaidEvent | null): void => {
    said = event === null ? said : saidStep(said, event)
    show()
  }
  timer.subscribe(() => {
    const before = seen
    seen = timer.getSnapshot()
    take(timerSays(before, seen))
  })
  log.subscribe(show)
  return {
    goTo: (next) => {
      on = next
      show()
    },
    say: (text) => take({ type: 'say', text }),
    waited: () => take({ type: 'time_up' }),
    heard: () => ({ timer: timerRegion.heard(), trouble: troubleRegion.heard() }),
  }
}
