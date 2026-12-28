import { type ReactNode, type Ref, useRef } from 'react'
import { PresetChevronIcon } from '../components/icons.tsx'
import { POP_OUT_WORDS } from '../timer/popOut.ts'
import type { PresetButtonView } from '../timer/presetPanel.ts'
import type { TimerMode } from '../timer/validation.ts'
import { useKeptFocus } from './useKeptFocus.ts'
import './PopOut.css'

export interface PopOutPresetProps {
  readonly ref: Ref<HTMLButtonElement>
  readonly view: PresetButtonView
  /** Before a session. Once one starts it takes no room, and can't be reached. */
  readonly shown: boolean
}

/** The preset's name beside the dots (handoff 4.12; D-157). It is cut short, unlike the one on the card. */
export function PopOutPreset({ ref, view, shown }: PopOutPresetProps) {
  return (
    <button ref={ref} type="button" className="popout-preset" data-shown={shown} inert={!shown} aria-label={view.name} data-timer-control="" data-preset-control="">
      <span className="popout-preset-face">
        <span className="popout-preset-text">{view.text}</span>
        <PresetChevronIcon className="popout-preset-chevron" />
      </span>
    </button>
  )
}

export interface PopOutCardProps {
  readonly own: Window
  readonly mode: TimerMode
  readonly name: ReactNode
  readonly clock: ReactNode
  /** The dots and the preset's name, or "Not saved" and Undo. */
  readonly sessions: ReactNode
  readonly buttons: ReactNode
  readonly bar: ReactNode
}

/**
 * The card in the pop-out (handoff 4.12, spec 6.5; D-157, D-189), where the
 * parts of the timer go in its two rows. TimerScreen makes them, with every
 * rule for what they do; this is only where they are. Which of them there is
 * room for, and how large the clock is, is in PopOut.css, by the size of the
 * window alone.
 */
export function PopOutCard({ own, mode, name, clock, sessions, buttons, bar }: PopOutCardProps) {
  const root = useRef<HTMLElement>(null)
  useKeptFocus(own, root)

  return (
    // It takes focus itself only where the main button has no room (useKeptFocus.ts), so it has no ring.
    <section ref={root} className="popout" data-mode={mode} aria-label={POP_OUT_WORDS.barLabel} tabIndex={-1}>
      <div className="popout-card">
        <div className="popout-face">
          <div className="popout-top">
            {name}
            {clock}
          </div>
          <div className="popout-foot">
            <div className="popout-sessions">{sessions}</div>
            <div className="popout-buttons">{buttons}</div>
          </div>
        </div>
        {bar}
      </div>
    </section>
  )
}
