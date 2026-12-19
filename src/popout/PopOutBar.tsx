import { type ComponentType, type KeyboardEvent, type Ref, type SyntheticEvent, useEffect, useEffectEvent, useRef, useState } from 'react'
import { flushSync } from 'react-dom'
import { ChevronIcon, PauseIcon, PlayIcon, SkipIcon, SpeakerIcon, StopIcon } from '../components/icons.tsx'
import { useStatusRegion } from '../components/useStatusRegion.ts'
import { useSessionLog, useSessionLogActions, useSessionLogSource } from '../storage/useSessionLog.ts'
import {
  type ChimeEvent,
  chimeToggleStep,
  type ChimeToggleView,
  chimeToggleView,
  expandButton,
  greyedSwitcherStops,
  POP_OUT_IDS,
  POP_OUT_WORDS,
  type PopOutIcon,
  popOutFocusOnTimerChange,
  popOutFocusToMove,
  type PopOutNumber,
  popOutNumbers,
  popOutShortcutFor,
  type PopOutSpoken,
  popOutSpoken,
  popOutStep,
  popOutView,
  presetSwitcherChange,
  type PresetSwitcherView,
  presetSwitcherView,
  runPresetSwitch,
  sectionResize,
} from '../timer/popOut.ts'
import { settingsInEffect } from '../timer/settings.ts'
import { runSettingsPageCommand, SETTINGS_PAGE_AT_REST, type SettingsPage } from '../timer/settingsPage.ts'
import { type FocusedElement, keyTargetOf } from '../timer/shortcuts.ts'
import { currentScreen, DISCARD_PROMPT, type FocusTarget, runScreenCommand, SCREEN_AT_REST, type ScreenEvent, type ScreenState } from '../timer/timerScreen.ts'
import { useTimer } from '../timer/useTimer.ts'
import { resizePopOut } from './popOutWindow.ts'
import './PopOutBar.css'

const ICONS: { readonly [I in PopOutIcon]: ComponentType } = {
  play: PlayIcon,
  pause: PauseIcon,
  stop: StopIcon,
  skip: SkipIcon,
}

/** The events a press or key in the pop-out can send: the timer buttons and the discard question (D-74). */
type PopOutEvent = Extract<ScreenEvent, { type: 'act' | 'keep_going' | 'discard' }>

const NOTHING_TO_STOP = (): void => undefined

/**
 * The element a key press came from, read through the pop-out window's own
 * element type: an element made in another window fails the main page's
 * `instanceof HTMLElement`.
 */
function keyTargetIn(window: Window, target: EventTarget | null): FocusedElement | null {
  const { HTMLElement: PopOutElement } = window as Window & typeof globalThis
  return target instanceof PopOutElement ? target : null
}

/** An element's height in CSS pixels, with its fractions; 0 when it isn't there. */
function heightOf(element: HTMLElement | null): number {
  return element?.getBoundingClientRect().height ?? 0
}

export interface PopOutSectionProps {
  readonly ref?: Ref<HTMLDivElement>
  readonly switcher: PresetSwitcherView
  readonly chime: ChimeToggleView
  readonly numbers: readonly PopOutNumber[]
  /** The select's value changed: its element, to put back if the switch is refused. */
  readonly onSwitcherChange: (select: HTMLSelectElement) => void
  readonly onSwitcherKey: (event: KeyboardEvent<HTMLSelectElement>) => void
  /** A pointer press on the switcher, before the browser opens its list. */
  readonly onSwitcherPress: (event: SyntheticEvent<HTMLSelectElement>) => void
  readonly onChimePress: () => void
}

/**
 * The expanded section (mockup C, "Expanded"; D-118, D-121): the preset
 * switcher and the Chime toggle side by side, both 44 px tall, then the
 * numbers, or a failed Chime save's message in their place. Display only:
 * every word and state comes from popOut.ts; PopOutBar runs the presses.
 */
export function PopOutSection({ ref, switcher, chime, numbers, onSwitcherChange, onSwitcherKey, onSwitcherPress, onChimePress }: PopOutSectionProps) {
  const greyed = switcher.greyed !== null
  return (
    <div ref={ref} id={POP_OUT_IDS.section} className="popout-section">
      <div className="popout-controls">
        {/*
          The browser's own select (D-121). Greyed out it stays focusable: aria-disabled, the
          reason as its tooltip and description, and every press or key that would open or
          change it kept from the browser, Tab and Shift+Tab aside (greyedSwitcherStops).
          The chevron is drawn over it and lets presses through to it.
        */}
        <div className="popout-switcher has-tooltip" data-greyed={greyed}>
          <select
            className="popout-switcher-select"
            aria-label={switcher.label}
            aria-disabled={greyed ? true : undefined}
            aria-describedby={greyed ? POP_OUT_IDS.switcherReason : undefined}
            value={switcher.selected}
            onChange={(event) => onSwitcherChange(event.currentTarget)}
            onKeyDown={onSwitcherKey}
            onPointerDown={onSwitcherPress}
            onMouseDown={onSwitcherPress}
          >
            {switcher.options.map((option) => (
              <option key={option.id} value={option.id}>
                {option.label}
              </option>
            ))}
          </select>
          <ChevronIcon className="popout-switcher-chevron" direction="down" />
          {switcher.greyed !== null && (
            <span id={POP_OUT_IDS.switcherReason} className="tooltip" aria-hidden="true">
              {switcher.greyed}
            </span>
          )}
        </div>
        {/* The Settings page's Chime (D-114): its state is aria-pressed, so a change needs no announcement. */}
        <button
          type="button"
          className="popout-chime has-tooltip"
          aria-label={chime.name}
          aria-pressed={chime.pressed}
          aria-disabled={chime.greyed ? true : undefined}
          aria-describedby={chime.describedBy ?? undefined}
          data-greyed={chime.greyed}
          onClick={onChimePress}
        >
          <SpeakerIcon on={chime.pressed} />
          <span id={chime.greyed ? POP_OUT_IDS.chimeReason : undefined} className="tooltip tooltip-end" aria-hidden="true">
            {chime.tooltip}
          </span>
        </button>
      </div>
      {chime.problem !== null ? (
        // In the numbers' place until the next press; read out from the status region (D-109, D-121).
        <p id={POP_OUT_IDS.chimeMessage} className="popout-message" aria-hidden="true">
          {chime.problem}
        </p>
      ) : (
        <div className="popout-numbers">
          {numbers.map((number) => (
            // Read out with its label, never announced when it changes (D-121).
            <p key={number.key} className="popout-number" data-number={number.key}>
              <span className="popout-number-value tabular-nums" aria-hidden="true">
                {number.value}
              </span>
              <span className="popout-number-label" aria-hidden="true">
                {number.label}
              </span>
              <span className="visually-hidden">{number.spoken}</span>
            </p>
          ))}
        </div>
      )}
    </div>
  )
}

export interface PopOutBarProps {
  /** The Picture-in-Picture window it is drawn into. */
  readonly window: Window
  /** A preset switch from the pop-out was applied: the Timer page closes its edit popover and preset editor (D-121). */
  readonly onPresetSwitched: () => void
}

/**
 * The pop-out's slim bar and its expanded section (mockup option C; spec
 * 6.5, D-117, D-118, D-121), drawn by the main tab into the
 * Picture-in-Picture window's document. Display only (D-69): what it shows,
 * what its keys do, where focus goes and how much the window grows come from
 * popOut.ts and timerScreen.ts, the Chime toggle's rules from
 * settingsPage.ts, and it acts on the main tab's timer store and session log.
 *
 * It keeps its own discard question (one per window): Stop under 15 minutes
 * replaces the bar with "Discard this session?" (D-74); the section, if open,
 * stays (D-121). Pausing or resuming from the main tab leaves the question
 * open; a step that ends or discards the session closes it in both windows
 * (D-120). Space and S work while the pop-out has focus, from a listener on
 * the pop-out's window; the main tab's own listener never hears them
 * (D-120). Its status region reads out the same announcements as the main
 * tab's (D-107, D-109), and the Chime toggle's failed save (D-121).
 *
 * Show more opens the section and Show less closes it; the pop-out always
 * opens with it closed, and nothing is stored (D-118). Each resizes the
 * window inside its own press, where the browser allows (D-121).
 */
export function PopOutBar({ window: popOut, onPresetSwitched }: PopOutBarProps) {
  const { snapshot, store } = useTimer()
  const { state, view, announcement, announcementCount } = snapshot
  const log = useSessionLog()
  const { getSnapshot: storageSnapshot } = useSessionLogSource()
  const { changeSetting } = useSessionLogActions()
  const [storedScreen, setStoredScreen] = useState<ScreenState>(SCREEN_AT_REST)
  // The latest screen state, for a key or a timer change that comes before React re-renders.
  const latestScreen = useRef<ScreenState>(SCREEN_AT_REST)
  const shown = popOutView(view, storedScreen)

  const [expanded, setExpanded] = useState(false)
  const latestExpanded = useRef(false)
  /** What Show more actually added to the window's height, as measured (D-121). */
  const added = useRef(0)
  const stopMeasuring = useRef(NOTHING_TO_STOP)

  const [chimePage, setChimePage] = useState<SettingsPage>(SETTINGS_PAGE_AT_REST)
  const latestChimePage = useRef<SettingsPage>(SETTINGS_PAGE_AT_REST)
  const chime = chimeToggleView(chimePage, log)

  // One status region for the timer's announcements and the Chime toggle's message, the newer of the two (D-121).
  const timerSpoken = { text: announcement, count: announcementCount }
  const [spokenState, setSpokenState] = useState<PopOutSpoken>(() => popOutSpoken(null, timerSpoken, chimePage.spoken))
  const nextSpoken = popOutSpoken(spokenState, timerSpoken, chimePage.spoken)
  if (nextSpoken !== spokenState) {
    setSpokenState(nextSpoken)
  }
  const spoken = useStatusRegion(nextSpoken.text, nextSpoken.count)

  const root = useRef<HTMLDivElement>(null)
  const barRow = useRef<HTMLDivElement>(null)
  const section = useRef<HTMLDivElement>(null)
  const primaryButton = useRef<HTMLButtonElement>(null)
  const secondaryButton = useRef<HTMLButtonElement>(null)
  const keepGoingButton = useRef<HTMLButtonElement>(null)
  const pendingFocus = useRef<FocusTarget | null>(null)
  const lastView = useRef(view)
  // A press in the pop-out is running its command: the press already said where focus goes.
  const runningCommand = useRef(false)
  // A switch from the preset switcher is running: focus stays on the switcher (D-121).
  const switching = useRef(false)

  /** Focus is in the pop-out: its window has focus, or one of its controls is its focused element. */
  function focusInPopOut(): boolean {
    const { document } = popOut
    const active = document.activeElement
    return document.hasFocus() || (active !== null && active !== document.body && root.current?.contains(active) === true)
  }

  function queueFocus(target: FocusTarget | null): void {
    const move = popOutFocusToMove(target, focusInPopOut())
    if (move !== null) {
      pendingFocus.current = move
    }
  }

  function setScreen(next: ScreenState): void {
    if (next !== latestScreen.current) {
      latestScreen.current = next
      setStoredScreen(next)
    }
  }

  /** Runs a press in the pop-out: its next screen state, the timer command, and where focus goes after the render (D-120). */
  function dispatch(event: PopOutEvent): void {
    // Catch up with the clock first, so the press meets the timer as it is right now.
    store.tick()
    const result = popOutStep(latestScreen.current, event, store.getSnapshot().view)
    setScreen(result.screen)
    queueFocus(result.focus)
    runningCommand.current = true
    try {
      runScreenCommand(store, result.command)
    } finally {
      runningCommand.current = false
    }
  }

  // Whenever the timer changes, from here, the main tab or by itself: a step not pressed here (a
  // run reaching zero, Stop or Skip break in the main tab) moves focus to Start/Pause, if focus is
  // in the pop-out, and the question closes once the step has passed (currentScreen). A switch
  // from the preset switcher leaves focus on it (D-121).
  const onTimerChange = useEffectEvent(() => {
    const after = store.getSnapshot().view
    if (!runningCommand.current) {
      queueFocus(popOutFocusOnTimerChange(latestScreen.current, lastView.current, after, switching.current ? 'switcher' : 'elsewhere'))
    }
    lastView.current = after
    setScreen(currentScreen(latestScreen.current, after))
  })
  useEffect(() => store.subscribe(() => onTimerChange()), [store])

  useEffect(() => {
    const target = pendingFocus.current
    pendingFocus.current = null
    if (target === 'keep_going') {
      keepGoingButton.current?.focus()
    } else if (target === 'stop' && secondaryButton.current !== null) {
      secondaryButton.current.focus()
    } else if (target !== null) {
      primaryButton.current?.focus()
    }
  })

  // Space and S while the pop-out has focus (D-120), with the main tab's guards and the
  // Keyboard shortcuts setting as the session log has it now (D-115).
  const onKeyDown = useEffectEvent((event: globalThis.KeyboardEvent) => {
    const now = store.getSnapshot().view
    const result = popOutShortcutFor(event, {
      target: keyTargetOf(keyTargetIn(popOut, event.target)),
      promptOpen: currentScreen(latestScreen.current, now).askingStop,
      shortcutsOn: settingsInEffect(storageSnapshot()).keyboardShortcuts,
      view: now,
    })
    if (result.preventDefault) {
      event.preventDefault()
    }
    const pressed = result.event
    if (pressed?.type === 'act' || pressed?.type === 'keep_going' || pressed?.type === 'discard') {
      dispatch(pressed)
    }
  })
  useEffect(() => {
    const listener = (event: globalThis.KeyboardEvent): void => onKeyDown(event)
    popOut.addEventListener('keydown', listener)
    return () => popOut.removeEventListener('keydown', listener)
  }, [popOut])

  // Closing the pop-out ends a measurement still under way.
  useEffect(() => () => stopMeasuring.current(), [])

  /**
   * Show more or Show less (D-118, D-121). The resize is asked for inside
   * this press, with nothing awaited first: browsers allow it only from one.
   * Show more draws the section at once, so its height can be measured, and
   * then grows the window by what is missing; Show less gives back what Show
   * more actually added. Focus stays on the button.
   */
  function toggleSection(): void {
    stopMeasuring.current()
    stopMeasuring.current = NOTHING_TO_STOP
    if (!latestExpanded.current) {
      latestExpanded.current = true
      flushSync(() => setExpanded(true))
      const resize = sectionResize(true, { window: popOut.innerHeight, bar: heightOf(barRow.current), section: heightOf(section.current) }, 0)
      added.current = 0
      stopMeasuring.current = resizePopOut(popOut, resize, (grown) => {
        added.current = grown
      })
    } else {
      const resize = sectionResize(false, { window: popOut.innerHeight, bar: heightOf(barRow.current), section: heightOf(section.current) }, added.current)
      added.current = 0
      resizePopOut(popOut, resize)
      latestExpanded.current = false
      setExpanded(false)
    }
  }

  /** Presets can't change right now (D-90), as the timer has it this moment. */
  function switcherGreyed(): boolean {
    return presetSwitcherView(store.getSnapshot().state).greyed !== null
  }

  /**
   * A choice in the preset switcher: the same switch as a chip (D-90), with
   * no announcement, focus left on the switcher, and the Timer page's edit
   * popover and preset editor closed (D-121). A change the rules refuse
   * (greyed out, or the preset already selected) puts the select back.
   */
  function onSwitcherChange(select: HTMLSelectElement): void {
    store.tick()
    const presetId = presetSwitcherChange(store.getSnapshot().state, select.value)
    let applied = false
    switching.current = true
    try {
      applied = runPresetSwitch(store, presetId)
    } finally {
      switching.current = false
    }
    if (applied) {
      onPresetSwitched()
    } else {
      select.value = presetSwitcherView(store.getSnapshot().state).selected
    }
  }

  /** A pointer press on the greyed switcher would open its list: kept from the browser, and focus put on it as a click would. */
  function onSwitcherPress(event: SyntheticEvent<HTMLSelectElement>): void {
    if (switcherGreyed()) {
      event.preventDefault()
      event.currentTarget.focus()
    }
  }

  /** A press on the Chime toggle, or its save settling: the Settings page's rules for the Chime row (D-114, D-121). */
  function dispatchChime(event: ChimeEvent): void {
    const result = chimeToggleStep(latestChimePage.current, event, storageSnapshot())
    if (result.page !== latestChimePage.current) {
      latestChimePage.current = result.page
      setChimePage(result.page)
    }
    if (result.command !== null) {
      runSettingsPageCommand({ changeSetting, playChime: NOTHING_TO_STOP, askNotifications: NOTHING_TO_STOP }, result.command, (settled) => {
        if (settled.type === 'saved') {
          dispatchChime({ type: 'saved', result: settled.result })
        }
      })
    }
  }

  const PrimaryIcon = ICONS[shown.primary.icon]
  const { secondary } = shown
  const SecondaryIcon = secondary === null ? null : ICONS[secondary.icon]
  const expand = expandButton(expanded)
  const switcher = presetSwitcherView(state)

  return (
    <div ref={root} className="popout" data-tone={shown.tone}>
      {/* Keyed, so React replaces the row: reusing it would turn the focused Keep going into another button. */}
      {shown.asking ? (
        // Inline, as in the main tab (D-74). Keep going has focus, so a stray Enter or Space is safe.
        <div ref={barRow} key="prompt" className="popout-prompt" role="group" aria-labelledby="popout-prompt-question">
          <p id="popout-prompt-question" className="popout-prompt-question">
            {DISCARD_PROMPT.question}
          </p>
          <button ref={keepGoingButton} type="button" className="popout-text-button popout-keep-going" onClick={() => dispatch({ type: 'keep_going' })}>
            {DISCARD_PROMPT.keepGoing}
          </button>
          <button type="button" className="popout-text-button" onClick={() => dispatch({ type: 'discard' })}>
            {DISCARD_PROMPT.discard}
          </button>
        </div>
      ) : (
        <div ref={barRow} key="bar" className="popout-bar" role="group" aria-label={POP_OUT_WORDS.barLabel}>
          {/* The ring fills around Start/Pause as running time passes; the time says it in words. */}
          <button
            ref={primaryButton}
            type="button"
            className="popout-primary"
            aria-label={shown.primary.label}
            title={shown.primary.label}
            onClick={() => dispatch({ type: 'act', action: shown.primary.action })}
          >
            <svg className="popout-ring" viewBox="0 0 100 100" aria-hidden="true">
              <circle className="popout-ring-track" cx="50" cy="50" r="45" />
              <circle
                className="popout-ring-fill"
                cx="50"
                cy="50"
                r="45"
                pathLength={100}
                strokeDasharray={`${shown.ring * 100} 100`}
                data-empty={shown.ring === 0}
              />
            </svg>
            <span className="popout-primary-disc">
              <PrimaryIcon />
            </span>
          </button>
          {/* role="timer" is not a live region: screen readers aren't told every second. */}
          <p className="popout-time tabular-nums" role="timer">
            {shown.time}
          </p>
          {/* The mode only, never "paused": the play icon, the still time and "Resume" show that (D-117). */}
          <p className="popout-mode">{shown.mode}</p>
          <div className="popout-slot">
            {secondary !== null && SecondaryIcon !== null && (
              // Keyed by what it does: Stop and Skip break are different buttons, so focus never carries from one to the other.
              <button
                key={secondary.action}
                ref={secondaryButton}
                type="button"
                className="popout-icon-button"
                aria-label={secondary.label}
                title={secondary.label}
                onClick={() => dispatch({ type: 'act', action: secondary.action })}
              >
                <span className="popout-icon-button-face">
                  <SecondaryIcon />
                </span>
              </button>
            )}
          </div>
          {/* Show more / Show less (D-118): one button whose name follows the section, so focus stays on it. */}
          <div className="popout-slot">
            <button
              type="button"
              className="popout-icon-button popout-expand"
              aria-label={expand.label}
              title={expand.label}
              aria-expanded={expanded}
              aria-controls={expanded ? POP_OUT_IDS.section : undefined}
              onClick={toggleSection}
            >
              <span className="popout-icon-button-face">
                <ChevronIcon direction={expand.icon === 'chevron_up' ? 'up' : 'down'} />
              </span>
            </button>
          </div>
        </div>
      )}
      {/* The section stays while the discard question takes the bar's place (D-121). */}
      {expanded && (
        <PopOutSection
          ref={section}
          switcher={switcher}
          chime={chime}
          numbers={popOutNumbers({ todaySeconds: log.todaySeconds, todaySessions: log.todaySessions, view })}
          onSwitcherChange={onSwitcherChange}
          onSwitcherKey={(event) => {
            if (switcherGreyed() && greyedSwitcherStops(event)) {
              event.preventDefault()
            }
          }}
          onSwitcherPress={onSwitcherPress}
          onChimePress={() => dispatchChime({ type: 'toggle' })}
        />
      )}
      {/* Always in the window, so each change of state is read out when it happens (D-107, D-120). */}
      <p className="popout-status visually-hidden" role="status">
        {spoken}
      </p>
    </div>
  )
}
