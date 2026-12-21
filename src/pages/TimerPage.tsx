import { type ComponentType, Fragment, type ReactNode, type RefObject, useEffect, useEffectEvent, useRef, useState } from 'react'
import { PauseIcon, PlayIcon, PopOutIcon, SkipIcon, StopIcon } from '../components/icons.tsx'
import { PopoverDialog } from '../components/PopoverDialog.tsx'
import { useStatusRegion } from '../components/useStatusRegion.ts'
import { type PopOutControls, usePopOut } from '../popout/usePopOut.ts'
import { TIMER_STREAK_WORDS, timerStreakView } from '../stats/timerNumbers.ts'
import { formatTotal, spokenTotal } from '../stats/today.ts'
import { SPINNER_AFTER_MS, STORAGE_WORDS, type TimerPagePhase, timerPagePhase, unsavedMessage } from '../storage/sessionLog.ts'
import { useSessionLog, useSessionLogActions, useSessionLogSource } from '../storage/useSessionLog.ts'
import { TAB_WORDS } from '../tabs/tabCoordinator.ts'
import {
  BUTTON_FACES,
  dotStates,
  formatClock,
  IDLE_TITLE,
  modeLabel,
  nextLineRuns,
  pausedLabel,
  progressLabel,
  tabTitle,
  type TimerAction,
  type TimerButtonFace,
  timerControls,
} from '../timer/display.ts'
import {
  currentPresetEditor,
  type PresetEditor,
  type PresetEvent,
  type PresetFocus,
  presetEditorView,
  presetRow,
  presetStep,
  runPresetCommand,
} from '../timer/presetScreen.ts'
import { mainTabAfterPopOutSwitch, popOutButtonLabel } from '../timer/popOut.ts'
import { settingsInEffect } from '../timer/settings.ts'
import { keyTargetOf, shortcutFor, shortcutHints } from '../timer/shortcuts.ts'
import {
  chosenTagName,
  currentTagPicker,
  runTagChoice,
  type TagPicker as TagPickerState,
  type TagPickerContext,
  type TagPickerEvent,
  type TagPickerFocus,
  tagPickerOnTimerChange,
  tagPickerStep,
  tagPickerView,
  tagPill,
} from '../timer/tagPicker.ts'
import type { Tag } from '../timer/tags.ts'
import { EDIT_WORDS, lengthFieldName, lengthName, lengthRangeText } from '../timer/timeEdit.ts'
import {
  currentScreen,
  DISCARD_PROMPT,
  EDIT_POPOVER_ID,
  type FocusTarget,
  focusOnTimerChange,
  focusToMove,
  isFocusOnTimer,
  SCREEN_AT_REST,
  runScreenCommand,
  type ScreenEvent,
  type ScreenState,
  screenStep,
} from '../timer/timerScreen.ts'
import { useTimer } from '../timer/useTimer.ts'
import { PresetRow, type PresetRowHandle } from './PresetRow.tsx'
import { TagPicker, type TagPickerHandle } from './TagPicker.tsx'
import './TimerPage.css'

/**
 * The pop-out button at the top right of the Timer page (D-119): "Pop out
 * timer", or "Close pop-out" while it is open, as its name and tooltip. It
 * isn't one of the timer's controls (D-77), so pressing it leaves focus
 * where it was.
 */
function PopOutButton({ popOut }: { readonly popOut: PopOutControls }) {
  const label = popOutButtonLabel(popOut.open)
  return (
    <button type="button" className="timer-popout has-tooltip" aria-label={label} data-open={popOut.open} onClick={popOut.toggle}>
      <PopOutIcon />
      <span className="tooltip tooltip-end tooltip-below" aria-hidden="true">
        {label}
      </span>
    </button>
  )
}

/** The icon beside each button label. */
const ACTION_ICONS: { readonly [A in TimerAction]: ComponentType } = {
  start: PlayIcon,
  resume: PlayIcon,
  pause: PauseIcon,
  stop: StopIcon,
  skip: SkipIcon,
}

/**
 * A button's content at a fixed width: every face the button can show sits in
 * the same grid cell, and only the current one is visible (and read by screen
 * readers). The button is as wide as its longest face in any mode and font,
 * so it never changes width when its label changes.
 */
function ButtonFaces({ faces, current }: { faces: readonly TimerButtonFace[]; current: TimerButtonFace }) {
  return (
    <span className="timer-button-faces">
      {faces.map((face) => {
        const isCurrent = face.label === current.label
        const Icon = ACTION_ICONS[face.action]
        return (
          <span
            key={face.label}
            className="timer-button-face"
            data-current={isCurrent}
            aria-hidden={isCurrent ? undefined : true}
          >
            <Icon />
            {face.label}
          </span>
        )
      })}
    </span>
  )
}

/**
 * The timer itself (spec 6.1 to 6.3). Display only (D-69): every rule and
 * every word shown comes from src/timer. The time edit popover, the discard
 * prompt and where focus goes follow timerScreen.ts, the preset chips and
 * the preset editor presetScreen.ts, the tag pill and the tag picker
 * tagPicker.ts, and the shortcuts shortcuts.ts; this component renders their
 * state, runs the timer commands they return, creates a tag through the
 * session log, and moves keyboard focus.
 *
 * It is in the page only while this tab runs a loaded timer (D-81, D-88).
 * Whenever it leaves, its state goes with it: an open edit popover, preset
 * editor, tag picker or discard prompt closes without applying anything
 * (D-98, D-101), and the shortcuts stop listening.
 *
 * The Keyboard shortcuts setting (D-115) is read from the session log at
 * each key press, so a change in another tab applies at once.
 *
 * The pop-out button sits at the top right (D-119); the pop-out itself is
 * drawn by PopOutProvider, above the pages, so it carries on while another
 * page is open. A preset switch made in the pop-out closes the edit popover
 * and the preset editor here (D-121).
 *
 * Not here yet: Streak (phase 2).
 */
function TimerScreen({ focusOnShowRef }: { readonly focusOnShowRef: RefObject<boolean> }) {
  const { snapshot, store } = useTimer()
  const { state, view } = snapshot
  const popOut = usePopOut()
  const [storedScreen, setStoredScreen] = useState<ScreenState>(SCREEN_AT_REST)
  // The latest screen state, for a key or a timer change that comes before React re-renders.
  const latestScreen = useRef<ScreenState>(SCREEN_AT_REST)
  const screen = currentScreen(storedScreen, view)

  const editField = useRef<HTMLInputElement>(null)
  const timeButton = useRef<HTMLButtonElement>(null)
  const primaryButton = useRef<HTMLButtonElement>(null)
  const stopButton = useRef<HTMLButtonElement>(null)
  const keepGoingButton = useRef<HTMLButtonElement>(null)
  const pendingFocus = useRef<FocusTarget | null>(null)
  const [storedPresetEditor, setStoredPresetEditor] = useState<PresetEditor | null>(null)
  // The latest preset editor, for a key or a timer change that comes before React re-renders.
  const latestPresetEditor = useRef<PresetEditor | null>(null)
  const presetEditor = currentPresetEditor(storedPresetEditor, state)
  const presetRowHandle = useRef<PresetRowHandle>(null)
  const pendingPresetFocus = useRef<PresetFocus | null>(null)
  const lastView = useRef(view)
  // A user event's own command is running: the event already said where focus goes.
  const runningCommand = useRef(false)

  // The tags come from the session log (D-103). Its changes are followed as they happen, before
  // React re-renders, so the picker can close while focus is still inside it (D-107).
  const storage = useSessionLog()
  const { getSnapshot: storageSnapshot, subscribe: subscribeStorage } = useSessionLogSource()
  const { addTag } = useSessionLogActions()
  const latestTags = useRef<readonly Tag[] | null>(storage.tags)
  const [storedTagPicker, setStoredTagPicker] = useState<TagPickerState | null>(null)
  // The latest picker, for a key, a timer change or a create's result that comes before React re-renders.
  const latestTagPicker = useRef<TagPickerState | null>(null)
  const tagPickerHandle = useRef<TagPickerHandle>(null)
  const pendingTagFocus = useRef<Exclude<TagPickerFocus, 'primary'> | null>(null)
  // Numbers each opening of the picker, so a create's result finds the picker it came from.
  const tagSessions = useRef(0)
  const tagContext: TagPickerContext = { tags: storage.tags, chosen: state.tagId, mode: view.mode }
  const tagPicker = currentTagPicker(storedTagPicker, tagContext)
  // While the tags can't be read, the names last read (D-106).
  const tagName = chosenTagName(view.tagId, storage.tags, storage.lastReadTags)

  const { primary, secondary } = timerControls(view)
  const next = nextLineRuns(view, state.preset, tagName)
  const paused = pausedLabel(view)

  // Taken over with Use here, whose button has now left the page: focus goes
  // to Start/Pause, so the next Space starts or pauses, as after a step (D-77).
  // Focus the user has moved elsewhere since is left alone.
  useEffect(() => {
    if (!focusOnShowRef.current) {
      return
    }
    focusOnShowRef.current = false
    if (document.activeElement === null || document.activeElement === document.body) {
      primaryButton.current?.focus()
    }
  }, [focusOnShowRef])

  /**
   * Queues a focus move for after the next render, if it applies: decided
   * now, while focus is still where the user left it (D-77). Focus on the
   * preset row counts as on the timer (D-99).
   */
  function queueFocus(target: FocusTarget | null): void {
    const move = focusToMove(target, isFocusOnTimer(document.activeElement))
    if (move !== null) {
      pendingFocus.current = move
    }
  }

  /** Runs a user event: the next screen state, the timer command, and where focus goes after the render. */
  function dispatch(event: ScreenEvent): void {
    // Catch up with the clock first, so the event meets the timer as it is right now.
    store.tick()
    const result = screenStep(latestScreen.current, event, store.getSnapshot().view)
    latestScreen.current = result.screen
    setStoredScreen(result.screen)
    queueFocus(result.focus)
    runningCommand.current = true
    try {
      runScreenCommand(store, result.command)
    } finally {
      runningCommand.current = false
    }
  }

  /**
   * Runs a press on the chips or in the preset editor: the editor's next
   * state, the preset change, and where focus goes after the render (D-99).
   * The timer logic has the last word on a change (D-90): if it refuses,
   * nothing changes.
   */
  function dispatchPreset(event: PresetEvent): void {
    store.tick()
    const result = presetStep(latestPresetEditor.current, event, store.getSnapshot().state)
    latestPresetEditor.current = result.editor
    setStoredPresetEditor(result.editor)
    if (result.focus !== null) {
      pendingPresetFocus.current = result.focus
    }
    runningCommand.current = true
    try {
      runPresetCommand(store, result.command)
    } finally {
      runningCommand.current = false
    }
  }

  /** The picker's context as it is right now: the timer from the store, the tags as last heard from the session log. */
  function tagContextNow(): TagPickerContext {
    const { state: stateNow, view: viewNow } = store.getSnapshot()
    return { tags: latestTags.current, chosen: stateNow.tagId, mode: viewNow.mode }
  }

  function setTagPicker(next: TagPickerState | null): void {
    if (next !== latestTagPicker.current) {
      latestTagPicker.current = next
      setStoredTagPicker(next)
    }
  }

  /**
   * Runs a press on the pill, a key or a press in the tag picker, or a
   * create's result: the picker's next state, the choice or the create, and
   * where focus goes after the render (D-101, D-107). The timer logic has the
   * last word on a choice: during a break it refuses it.
   */
  function dispatchTag(event: TagPickerEvent): void {
    // Catch up with the clock first: a run that ended meanwhile closes the picker, and the event does nothing.
    store.tick()
    const result = tagPickerStep(latestTagPicker.current, event, tagContextNow())
    setTagPicker(result.picker)
    if (result.focus === 'primary') {
      queueFocus('primary')
    } else if (result.focus !== null) {
      pendingTagFocus.current = result.focus
    }
    const { command } = result
    if (command?.type === 'choose') {
      runningCommand.current = true
      try {
        runTagChoice(store, command)
      } finally {
        runningCommand.current = false
      }
    } else if (command?.type === 'create') {
      void addTag(command.name).then((created) => dispatchTag({ type: 'created', session: command.session, result: created }))
    }
  }

  function openTagPicker(): void {
    tagSessions.current += 1
    dispatchTag({ type: 'open', session: tagSessions.current })
  }

  // Whenever the session log changes: a change in another tab refreshes the
  // open list, its highlight moving to the first row if its row has gone,
  // and if the tags stop being readable (the tab went out of date) a picker
  // with a list closes with no change, focus going to Start/Pause if it was
  // inside (D-101, D-107). Decided now, while the picker is still in the page.
  const onStorageChange = useEffectEvent(() => {
    latestTags.current = storageSnapshot().tags
    const before = latestTagPicker.current
    const now = currentTagPicker(before, tagContextNow())
    if (before !== null && now === null) {
      queueFocus('primary')
    }
    setTagPicker(now)
  })
  useEffect(() => subscribeStorage(() => onStorageChange()), [subscribeStorage])

  // Whenever the timer changes: a change by itself (a run that ended, the
  // prompt closing at 15:00) moves focus as timerScreen.ts says, and the
  // stored state keeps in step (once the run starts the edit is gone, and
  // once 15:00 closes the prompt it stays closed, so a later session doesn't
  // find it open; the preset editor closes if presets can no longer change;
  // the tag picker closes when a run ends or a break comes, D-107).
  const onTimerChange = useEffectEvent(() => {
    const snapshotNow = store.getSnapshot()
    const after = snapshotNow.view
    if (!runningCommand.current) {
      queueFocus(focusOnTimerChange(latestScreen.current, lastView.current, after))
    }
    setTagPicker(tagPickerOnTimerChange(latestTagPicker.current, lastView.current, after))
    lastView.current = after
    const inStep = currentScreen(latestScreen.current, after)
    if (inStep !== latestScreen.current) {
      latestScreen.current = inStep
      setStoredScreen(inStep)
    }
    const editorInStep = currentPresetEditor(latestPresetEditor.current, snapshotNow.state)
    if (editorInStep !== latestPresetEditor.current) {
      latestPresetEditor.current = editorInStep
      setStoredPresetEditor(editorInStep)
    }
  })
  useEffect(() => store.subscribe(() => onTimerChange()), [store])

  // A switch from the pop-out's preset switcher: the edit popover and the preset editor close
  // without applying, as with Use here, since what they were opened for has changed (D-121).
  // Focus isn't moved here: the press was in the pop-out.
  const onPopOutSwitch = useEffectEvent(() => {
    const open = mainTabAfterPopOutSwitch({ screen: latestScreen.current, editor: latestPresetEditor.current })
    if (open.screen !== latestScreen.current) {
      latestScreen.current = open.screen
      setStoredScreen(open.screen)
    }
    if (open.editor !== latestPresetEditor.current) {
      latestPresetEditor.current = open.editor
      setStoredPresetEditor(open.editor)
    }
  })
  const onPresetSwitch = popOut?.onPresetSwitch
  useEffect(() => onPresetSwitch?.(() => onPopOutSwitch()), [onPresetSwitch])

  function moveFocus(target: FocusTarget): void {
    if (target === 'edit_field') {
      editField.current?.focus()
      editField.current?.select()
    } else if (target === 'time') {
      timeButton.current?.focus()
    } else if (target === 'keep_going') {
      keepGoingButton.current?.focus()
    } else if (target === 'stop' && stopButton.current !== null && !stopButton.current.disabled) {
      stopButton.current.focus()
    } else {
      primaryButton.current?.focus()
    }
  }

  useEffect(() => {
    const target = pendingFocus.current
    pendingFocus.current = null
    if (target !== null) {
      moveFocus(target)
    }
    const presetTarget = pendingPresetFocus.current
    pendingPresetFocus.current = null
    if (presetTarget === 'primary') {
      primaryButton.current?.focus()
    } else if (presetTarget !== null) {
      presetRowHandle.current?.focus(presetTarget)
    }
    const tagTarget = pendingTagFocus.current
    pendingTagFocus.current = null
    if (tagTarget !== null) {
      tagPickerHandle.current?.focus(tagTarget)
    }
  })

  // Shortcuts work while the timer is shown on this page, and only then (D-75, D-81).
  const onKeyDown = useEffectEvent((event: KeyboardEvent) => {
    const { state: stateNow, view: now } = store.getSnapshot()
    const open = currentScreen(latestScreen.current, now)
    const result = shortcutFor(event, {
      // A greyed-out chip's aria-disabled is read from the element (D-99).
      target: keyTargetOf(event.target instanceof HTMLElement ? event.target : null),
      editOpen: open.edit !== null,
      promptOpen: open.askingStop,
      presetEditorOpen: currentPresetEditor(latestPresetEditor.current, stateNow) !== null,
      tagPickerOpen: currentTagPicker(latestTagPicker.current, tagContextNow()) !== null,
      // As the session log has it now: another tab's change applies at once, with no reload (D-114, D-115).
      shortcutsOn: settingsInEffect(storageSnapshot()).keyboardShortcuts,
      view: now,
    })
    if (result.preventDefault) {
      event.preventDefault()
    }
    if (result.event?.type === 'open_tag_picker') {
      openTagPicker()
    } else if (result.event !== null) {
      dispatch(result.event)
    }
  })
  useEffect(() => {
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [])

  const { edit } = screen
  const time = formatClock(view.remainingSeconds)

  let timeElement: ReactNode
  if (view.status === 'idle') {
    // Before the run starts, the time is a button that opens the edit popover
    // (D-29, D-78). The digits stay as they are until a new length is saved.
    timeElement = (
      <button
        ref={timeButton}
        type="button"
        className="timer-time timer-time-button tabular-nums has-tooltip"
        aria-describedby="timer-time-tooltip"
        aria-haspopup="dialog"
        aria-expanded={edit !== null}
        aria-controls={edit !== null ? EDIT_POPOVER_ID : undefined}
        data-timer-control=""
        onClick={() => dispatch({ type: 'open_edit' })}
      >
        <span className="visually-hidden">{`${lengthName(view.mode)} `}</span>
        {time}
        <span id="timer-time-tooltip" className="tooltip" aria-hidden="true">
          {EDIT_WORDS.tooltip}
        </span>
      </button>
    )
  } else {
    // role="timer" is not a live region: screen readers aren't told every second.
    timeElement = (
      <p className="timer-time tabular-nums" role="timer">
        {time}
      </p>
    )
  }

  return (
    <>
      {/* The pop-out button sits beside the chip row, on the right; the row keeps to the middle (D-119). */}
      <div className="timer-top" data-popout={popOut?.buttonShown === true}>
        <PresetRow
          ref={presetRowHandle}
          row={presetRow(state)}
          editor={presetEditor}
          editorView={presetEditor === null ? null : presetEditorView(presetEditor, state)}
          onEvent={dispatchPreset}
        />
        {popOut?.buttonShown === true && <PopOutButton popOut={popOut} />}
      </div>
      <div className="timer-main">
        <div className="timer-status">
          {paused !== null && <p className="timer-paused">{paused}</p>}
          <p className="timer-mode">{modeLabel(view)}</p>
          {/* The label says the same in words, so screen readers skip the dots. */}
          <div className="timer-dots" aria-hidden="true">
            {dotStates(view).map((dot, index) => (
              // The dots never reorder, so their position is their identity.
              <span key={index} className="timer-dot" data-state={dot} />
            ))}
          </div>
        </div>

        <div
          className="timer-progress"
          role="progressbar"
          aria-label={progressLabel(view.mode)}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={Math.round(view.progress * 100)}
        >
          <div className="timer-progress-fill" style={{ width: `${view.progress * 100}%` }} />
        </div>

        {timeElement}

        {edit !== null && (
          <PopoverDialog
            id={EDIT_POPOVER_ID}
            label={lengthName(view.mode)}
            className="timer-edit-popover"
            okLabel={EDIT_WORDS.ok}
            cancelLabel={EDIT_WORDS.cancel}
            onOk={() => dispatch({ type: 'edit_ok' })}
            onCancel={() => dispatch({ type: 'edit_cancel' })}
            onDismiss={() => dispatch({ type: 'edit_dismiss' })}
          >
            {/* The whole row is the label, so a press beside the field or on "min" goes to the field (PopoverDialog.css). */}
            <label htmlFor="timer-edit-field" className="popover-field-row">
              <span className="visually-hidden">{lengthFieldName(view.mode)}</span>
              <input
                ref={editField}
                id="timer-edit-field"
                className="popover-field tabular-nums"
                type="text"
                inputMode="numeric"
                enterKeyHint="done"
                autoComplete="off"
                spellCheck={false}
                value={edit.text}
                aria-invalid={edit.error !== null}
                aria-describedby="timer-edit-range"
                onChange={(event) => dispatch({ type: 'edit_text', text: event.target.value })}
              />
              <span className="popover-unit" aria-hidden="true">
                {EDIT_WORDS.unit}
              </span>
            </label>
            <p id="timer-edit-range" className="popover-hint" data-error={edit.error !== null}>
              {edit.error ?? lengthRangeText(view.mode)}
            </p>
            {/* What's wrong after OK or Enter, read out at once. Empty otherwise, so typing again isn't announced. */}
            <p className="visually-hidden" role="alert">
              {edit.error}
            </p>
          </PopoverDialog>
        )}

        {/* The tag pill during focus; during a break, what comes next, in the same place (D-100, D-101). */}
        <div className="timer-below">
          {next !== null ? (
            // Each run stays whole, so in a narrow window the line breaks only after a "·" (D-108). The runs
            // never reorder, so they are keyed by position: a tag named like another run ("Session 3 ·") would
            // repeat a key made from the text (D-109).
            <p className="timer-next">
              {next.map((run, index) => (
                <Fragment key={index}>
                  {index > 0 ? ' ' : null}
                  <span className="timer-next-run">{run}</span>
                </Fragment>
              ))}
            </p>
          ) : (
            <TagPicker
              ref={tagPickerHandle}
              pill={tagPill(tagName)}
              picker={tagPicker === null ? null : tagPickerView(tagPicker, tagContext)}
              onOpen={openTagPicker}
              onEvent={dispatchTag}
            />
          )}
        </div>

        {/* Keyed, so React replaces the row: reusing it would turn the focused Keep going into Stop, focus and all. */}
        {screen.askingStop ? (
          // Inline, not a browser dialog (D-74). Keep going has focus, so a stray Enter or Space is safe.
          <div
            key="prompt"
            className="timer-buttons timer-prompt"
            role="group"
            aria-labelledby="timer-prompt-question"
            data-timer-control=""
          >
            <p id="timer-prompt-question" className="timer-prompt-question">
              {DISCARD_PROMPT.question}
            </p>
            <button
              ref={keepGoingButton}
              type="button"
              className="timer-button timer-primary"
              onClick={() => dispatch({ type: 'keep_going' })}
            >
              {DISCARD_PROMPT.keepGoing}
            </button>
            <button type="button" className="timer-button timer-secondary" onClick={() => dispatch({ type: 'discard' })}>
              {DISCARD_PROMPT.discard}
            </button>
          </div>
        ) : (
          <div key="buttons" className="timer-buttons" data-timer-control="">
            <button
              ref={primaryButton}
              type="button"
              className="timer-button timer-primary"
              onClick={() => dispatch({ type: 'act', action: primary.action })}
            >
              <ButtonFaces faces={BUTTON_FACES.primary} current={primary} />
            </button>
            <button
              ref={stopButton}
              type="button"
              className="timer-button timer-secondary"
              disabled={!secondary.enabled}
              onClick={() => dispatch({ type: 'act', action: secondary.action })}
            >
              <ButtonFaces faces={BUTTON_FACES.secondary} current={secondary} />
            </button>
          </div>
        )}
      </div>
    </>
  )
}

/** True once `active` has stayed true for `delayMs`, and false again as soon as it isn't. */
function useShownAfter(active: boolean, delayMs: number): boolean {
  const [elapsed, setElapsed] = useState(false)
  useEffect(() => {
    if (!active) {
      return undefined
    }
    const timeout = window.setTimeout(() => setElapsed(true), delayMs)
    return () => {
      window.clearTimeout(timeout)
      setElapsed(false)
    }
  }, [active, delayMs])
  return active && elapsed
}

/** The words a phase announces in the page's status region, if any. */
function phaseNotice(phase: TimerPagePhase, details: { restoreFailed: boolean; noAnswer: boolean; spinner: boolean }): string | null {
  switch (phase) {
    case 'ready':
      return details.restoreFailed ? STORAGE_WORDS.restoreFailed : null
    case 'upgrading':
      return STORAGE_WORDS.upgradeBlocked
    case 'out_of_date':
      return TAB_WORDS.outOfDate
    case 'elsewhere':
      return details.noAnswer ? TAB_WORDS.noAnswer : null
    case 'loading':
      return details.spinner ? STORAGE_WORDS.loading : null
  }
}

/**
 * The Timer page (spec 3.2, 6.2). The timer shows only while this tab runs
 * it, and only once the saved timer has been read (D-88); until then the page
 * shows nothing, or a spinner if reading takes longer than 300 ms. In its
 * place the page says when a database upgrade waits for an older tab (D-88),
 * or that another tab runs the timer, with Use here (D-81). Which of these it
 * is comes from the session log (src/storage), as do Today's total and the
 * messages about saving and restoring (D-82, D-85, D-87).
 */
export function TimerPage() {
  const { snapshot } = useTimer()
  const { view, announcement, announcementCount, loaded } = snapshot
  const storage = useSessionLog()
  const { askForTimer } = useSessionLogActions()
  const phase = timerPagePhase(storage, loaded)
  const ready = phase === 'ready'
  // Each announcement once, even in the same words as the last (D-107).
  const spoken = useStatusRegion(ready ? announcement : '', announcementCount)
  const spinner = useShownAfter(phase === 'loading', SPINNER_AFTER_MS)
  // Use here was pressed, so focus follows into the timer when it arrives.
  const focusOnShowRef = useRef(false)

  const title = ready ? tabTitle(view) : IDLE_TITLE
  useEffect(() => {
    document.title = title
  }, [title])

  const saveMessage = unsavedMessage(storage.unsaved)
  const restoreFailed = ready && storage.restoreFailed
  const noAnswer = phase === 'elsewhere' && storage.tab === 'no_answer'
  const notice = phaseNotice(phase, { restoreFailed, noAnswer, spinner })

  let main: ReactNode
  switch (phase) {
    case 'ready':
      main = <TimerScreen focusOnShowRef={focusOnShowRef} />
      break
    case 'elsewhere':
      main = (
        <div className="timer-main">
          <div className="timer-notice">
            <p className="timer-notice-title">{TAB_WORDS.elsewhere}</p>
            {/* Read out from the status region below when it appears. */}
            {noAnswer && (
              <p className="timer-notice-detail" aria-hidden="true">
                {TAB_WORDS.noAnswer}
              </p>
            )}
            <button
              type="button"
              className="timer-button timer-primary"
              onClick={() => {
                focusOnShowRef.current = true
                askForTimer()
              }}
            >
              {TAB_WORDS.useHere}
            </button>
          </div>
        </div>
      )
      break
    case 'out_of_date':
      // A newer version runs in another tab: this one never takes the timer, and reloads only when asked (D-95).
      main = (
        <div className="timer-main">
          <div className="timer-notice">
            {/* Read out from the status region below when it appears. */}
            <p className="timer-notice-title" aria-hidden="true">
              {TAB_WORDS.outOfDate}
            </p>
            <button type="button" className="timer-button timer-primary" onClick={() => window.location.reload()}>
              {TAB_WORDS.reloadTab}
            </button>
          </div>
        </div>
      )
      break
    case 'upgrading':
      main = (
        <div className="timer-main">
          <p className="timer-notice-title" aria-hidden="true">
            {STORAGE_WORDS.upgradeBlocked}
          </p>
        </div>
      )
      break
    case 'loading':
      main = <div className="timer-main">{spinner && <span className="timer-spinner" aria-hidden="true" />}</div>
      break
  }

  const streak = storage.streak === null ? null : timerStreakView(storage.streak)

  return (
    <section className="timer" data-mode={ready ? view.mode : 'focus'} aria-labelledby="timer-heading">
      <h1 id="timer-heading" className="visually-hidden">
        Timer
      </h1>

      {main}

      <footer className="timer-footer">
        {/* Screen readers get these from the status regions below, once. */}
        {restoreFailed && (
          <p className="timer-message" aria-hidden="true">
            {STORAGE_WORDS.restoreFailed}
          </p>
        )}
        {/* A counted session that isn't saved (D-85). */}
        {saveMessage !== null && (
          <p className="timer-message" aria-hidden="true">
            {saveMessage}
          </p>
        )}
        {/* Only where the shortcuts work: with the timer shown here (D-75, D-81), and while they are on (D-115). Today and Streak stay on the right. */}
        {ready && settingsInEffect(storage).keyboardShortcuts && (
          <ul className="timer-shortcuts" aria-label="Keyboard shortcuts">
            {shortcutHints(view).map((hint) => (
              <li key={hint.key}>
                <kbd>{hint.key}</kbd> {hint.label}
              </li>
            ))}
          </ul>
        )}
        {/*
          Today and the current streak, all tags (D-137). Shown only while the
          saved sessions can be read, so a wrong number never shows (D-82).
          Screen readers get the total in words, not "1h 15m", and the streak
          as one sentence, never a "·". Neither is announced when it changes.
        */}
        {storage.todaySeconds !== null && (
          <div className="timer-numbers">
            <p className="timer-today">
              Today <strong className="timer-today-value">
                <span aria-hidden="true">{formatTotal(storage.todaySeconds)}</span>
                <span className="visually-hidden">{spokenTotal(storage.todaySeconds)}</span>
              </strong>
            </p>
            {streak !== null && (
              <p className="timer-streak">
                <span className="timer-separator" aria-hidden="true">
                  {TIMER_STREAK_WORDS.separator}
                </span>
                <span aria-hidden="true">
                  {`${streak.label} `}
                  <strong className="timer-streak-value" data-accent={streak.accent}>
                    {streak.value}
                  </strong>
                  {streak.atRiskWords !== null && <span className="timer-streak-at-risk">{` ${streak.atRiskWords}`}</span>}
                </span>
                <span className="visually-hidden">{streak.spoken}</span>
              </p>
            )}
          </div>
        )}
      </footer>

      {/* Always in the page, so each message is read out when it appears. */}
      {/* Changes of state only: session ended, break started, paused (spec 6.3), a preset switched (D-99), a tag chosen (D-107). */}
      <p className="visually-hidden" role="status">
        {spoken}
      </p>
      <p className="visually-hidden" role="status">
        {saveMessage ?? ''}
      </p>
      <p className="visually-hidden" role="status">
        {notice ?? ''}
      </p>
    </section>
  )
}
