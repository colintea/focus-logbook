import { type ChangeEvent, type FocusEvent, type KeyboardEvent as ReactKeyboardEvent, type ReactNode, type RefObject, useEffect, useEffectEvent, useRef, useState } from 'react'
import { TodayIcon } from '../components/icons.tsx'
import { PageHeader } from '../components/PageHeader.tsx'
import { PopoverDialog } from '../components/PopoverDialog.tsx'
import { useStatusRegion } from '../components/useStatusRegion.ts'
import { usePopOut } from '../popout/usePopOut.ts'
import { AROUND_CARD_WORDS, aroundCard, type CardLine } from '../shell/aroundCard.ts'
import { PAGE_WORDS } from '../shell/pages.ts'
import { type FinishedFrom, type FinishedList as FinishedListView, finishedList, rowDropped } from '../stats/finished.ts'
import { headerTotal } from '../stats/today.ts'
import { SPINNER_AFTER_MS, STORAGE_WORDS, type TimerPagePhase, timerPagePhase } from '../storage/sessionLog.ts'
import { useSessionLog, useSessionLogActions, useSessionLogSource } from '../storage/useSessionLog.ts'
import { TAB_WORDS } from '../tabs/tabCoordinator.ts'
import { type DotState, dotStates, formatClock, modeName, progressLabel, sessionLabel, timerControls, upNext } from '../timer/display.ts'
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
import { mainTabAfterPopOutSwitch } from '../timer/popOut.ts'
import { settingsInEffect } from '../timer/settings.ts'
import { keyTargetOf, shortcutFor } from '../timer/shortcuts.ts'
import {
  chosenTagName,
  currentTagPicker,
  runTagChoice,
  TAG_PICKER_WORDS,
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
import { type NameContext, type NameEdit, type NameEvent, nameFieldShown, nameKey, nameStep, runNameStep, TASK_NAME_WORDS } from '../timer/taskName.ts'
import { EDIT_WORDS, lengthFieldName, lengthName, lengthRangeText } from '../timer/timeEdit.ts'
import {
  currentScreen,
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
import { typedTaskName } from '../timer/validation.ts'
import { FinishedList } from './FinishedList.tsx'
import { PresetRow, type PresetRowHandle } from './PresetRow.tsx'
import { TagPicker, type TagPickerHandle } from './TagPicker.tsx'
import './TimerPage.css'

/**
 * A session's dot (handoff 4.2): filled with a check when it is done, an
 * outline in the accent for the session at hand, a grey one for the rest.
 */
function SessionDot({ state }: { readonly state: DotState }) {
  return (
    <svg className="card-dot" data-state={state} width="18" height="18" viewBox="0 0 18 18" fill="none">
      <circle cx="9" cy="9" r="7.6" strokeWidth="1.6" />
      {state === 'done' && <path d="M5.6 9.3l2.3 2.3 4.5-4.9" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />}
    </svg>
  )
}

/**
 * The preset row and the card with the session on it (handoff 4.2). Display
 * only (D-69): every rule and every word shown comes from src/timer. The
 * task name's field follows taskName.ts, the time edit popover and where
 * focus goes timerScreen.ts, the preset chips and the preset editor
 * presetScreen.ts, the tag pill and the tag picker tagPicker.ts, and the
 * shortcuts shortcuts.ts; this component renders their state, runs the timer
 * commands they return, creates a tag through the session log, and moves
 * keyboard focus.
 *
 * Stop works at once. The message that offers Undo after an early stop
 * belongs to the shell (src/shell/message.ts), since it stays when another
 * page opens.
 *
 * It is in the page only while this tab runs a loaded timer (D-81, D-88).
 * Whenever it leaves, its state goes with it: an open edit popover, preset
 * editor or tag picker closes without applying anything (D-98, D-101), the
 * name still being typed counts as finished, and the shortcuts stop
 * listening.
 *
 * The Keyboard shortcuts setting (D-115) is read from the session log at
 * each key press, so a change in another tab applies at once.
 *
 * The pop-out is drawn by PopOutProvider, above the pages, so it carries on
 * while another page is open. A preset switch made in it closes the edit
 * popover and the preset editor here (D-121).
 *
 * The preset row above the card stays until slice R5.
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
  const nameField = useRef<HTMLInputElement>(null)
  const [nameEdit, setStoredNameEdit] = useState<NameEdit | null>(null)
  // The latest state of the name's field, for a key or a timer change that comes before React re-renders.
  const latestNameEdit = useRef<NameEdit | null>(null)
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
  const next = upNext(view, state.taskName)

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

  function setNameEdit(next: NameEdit | null): void {
    if (next !== latestNameEdit.current) {
      latestNameEdit.current = next
      setStoredNameEdit(next)
    }
  }

  /** The timer as the name's field sees it right now. */
  function nameContextNow(): NameContext {
    const { state: stateNow, view: viewNow } = store.getSnapshot()
    return { name: stateNow.taskName, mode: viewNow.mode }
  }

  /**
   * Runs an event in the name's field (D-147, D-174): the field's next state,
   * the name on the card, an earlier task's tag, and where focus goes. A run
   * that ended meanwhile keeps the name as it was before this event.
   */
  function dispatchName(event: NameEvent): void {
    store.tick()
    const result = nameStep(latestNameEdit.current, event, nameContextNow())
    setNameEdit(result.edit)
    if (result.focus !== null) {
      pendingFocus.current = result.focus
    }
    runNameStep(store, result, storageSnapshot())
  }

  function onNameChange({ target }: ChangeEvent<HTMLInputElement>): void {
    const text = typedTaskName(target.value)
    if (text !== target.value) {
      // Cut at the limit (or a line break became a space): put it in the field here, so the cursor keeps its place.
      const caret = Math.min(target.selectionStart ?? text.length, text.length)
      target.value = text
      target.setSelectionRange(caret, caret)
    }
    dispatchName({ type: 'type', text })
  }

  function onNameKey(event: ReactKeyboardEvent<HTMLInputElement>): void {
    const meant = nameKey({ key: event.key, isComposing: event.nativeEvent.isComposing })
    if (meant !== null) {
      // Focus moves to the main button: without this the browser would let the same Enter press it.
      event.preventDefault()
      event.stopPropagation()
      dispatchName({ type: meant })
    }
  }

  function onNameBlur(event: FocusEvent<HTMLInputElement>): void {
    // Also when another window comes to the front, with the field still the page's active element (D-174).
    dispatchName({ type: 'leave', focusMoved: event.relatedTarget !== null })
  }

  // Leaving the page with the cursor still in the field finishes the name too (N3): Back, say.
  const onLeavingPage = useEffectEvent(() => {
    const result = nameStep(latestNameEdit.current, { type: 'leave', focusMoved: true }, nameContextNow())
    latestNameEdit.current = null
    runNameStep(store, result, storageSnapshot())
  })
  useEffect(() => () => onLeavingPage(), [])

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

  // Whenever the timer changes: a change by itself (a run that ended) moves
  // focus as timerScreen.ts says, and the stored state keeps in step (once the
  // run starts the edit is gone; the preset editor closes if presets can no
  // longer change; the tag picker closes when a run ends or a break comes,
  // D-107; a start from the pop-out finishes the name being typed, D-174).
  const onTimerChange = useEffectEvent(() => {
    const snapshotNow = store.getSnapshot()
    const after = snapshotNow.view
    if (!runningCommand.current) {
      queueFocus(focusOnTimerChange(latestScreen.current, lastView.current, after))
    }
    setTagPicker(tagPickerOnTimerChange(latestTagPicker.current, lastView.current, after))
    const hasStarted = lastView.current.status === 'idle' && after.status !== 'idle'
    lastView.current = after
    // The field goes with a break unless the cursor is in it. It can still be what has focus, in a window behind
    // another one: then focus goes to the main button, so it is never lost (D-174).
    if (document.activeElement !== null && document.activeElement === nameField.current && !nameFieldShown(latestNameEdit.current, after.mode)) {
      pendingFocus.current = 'primary'
    }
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
    if (hasStarted && latestNameEdit.current !== null) {
      dispatchName({ type: 'started' })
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
      // Only the pop-out asks before it discards (D-149).
      promptOpen: false,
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
    // Before the run starts, the clock is a button that opens the edit popover
    // (D-78). The digits stay as they are until a new length is saved.
    timeElement = (
      <button
        ref={timeButton}
        type="button"
        className="card-clock card-clock-button tabular-nums"
        aria-haspopup="dialog"
        aria-expanded={edit !== null}
        aria-controls={edit !== null ? EDIT_POPOVER_ID : undefined}
        data-timer-control=""
        onClick={() => dispatch({ type: 'open_edit' })}
      >
        <span className="visually-hidden">{`${lengthName(view.mode)} `}</span>
        {time}
      </button>
    )
  } else {
    // role="timer" is not a live region: screen readers aren't told every second.
    timeElement = (
      <p className="card-clock tabular-nums" role="timer">
        {time}
      </p>
    )
  }

  return (
    <>
      <PresetRow
        ref={presetRowHandle}
        row={presetRow(state)}
        editor={presetEditor}
        editorView={presetEditor === null ? null : presetEditorView(presetEditor, state)}
        onEvent={dispatchPreset}
      />
      <div className="card">
        <div className="card-top">
          {/* The name and the tag; on a break, which break it is and what comes next, in the same places. */}
          <div className="card-side">
            {nameFieldShown(nameEdit, view.mode) ? (
              // Keyed, so it stays the same element, cursor and all, when the session ends while you type (D-174).
              // It isn't a timer control (data-timer-control): a step never takes focus from it (D-77).
              <input
                key="name"
                ref={nameField}
                className="card-name"
                type="text"
                aria-label={TASK_NAME_WORDS.hint}
                placeholder={TASK_NAME_WORDS.hint}
                autoComplete="off"
                enterKeyHint="done"
                value={nameEdit?.text ?? state.taskName}
                onFocus={() => dispatchName({ type: 'focus' })}
                onChange={onNameChange}
                onKeyDown={onNameKey}
                onBlur={onNameBlur}
              />
            ) : (
              <p key="break" className="card-break">
                {modeName(view.mode)}
              </p>
            )}
            {next === null ? (
              <TagPicker
                key="tag"
                ref={tagPickerHandle}
                pill={tagPill(tagName)}
                tooltip={settingsInEffect(storage).keyboardShortcuts ? TAG_PICKER_WORDS.tooltipWithKey : TAG_PICKER_WORDS.tooltip}
                picker={tagPicker === null ? null : tagPickerView(tagPicker, tagContext)}
                onOpen={openTagPicker}
                onEvent={dispatchTag}
              />
            ) : (
              <p key="next" className="card-next">
                {next}
              </p>
            )}
          </div>
          {timeElement}
        </div>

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

        <div
          className="card-bar"
          role="progressbar"
          aria-label={progressLabel(view.mode)}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={Math.round(view.progress * 100)}
        >
          <div className="card-bar-fill" style={{ width: `${view.progress * 100}%` }} />
        </div>

        <div className="card-foot">
          <div className="card-sessions">
            {/* The words beside them say the same, so screen readers skip the dots. */}
            <div className="card-dots" aria-hidden="true">
              {dotStates(view).map((dot, index) => (
                // The dots never reorder, so their position is their identity.
                <SessionDot key={index} state={dot} />
              ))}
            </div>
            <p className="card-sessions-label">{sessionLabel(view)}</p>
          </div>
          <div className="card-buttons" data-timer-control="">
            {/* Only while there is something to stop or skip. Before the main button, which so keeps its place and its element. */}
            {secondary.enabled && (
              <button key="secondary" type="button" className="card-button card-secondary" onClick={() => dispatch({ type: 'act', action: secondary.action })}>
                {secondary.label}
              </button>
            )}
            {/* data-timer-primary: the shell finds it after Undo. */}
            <button
              key="primary"
              ref={primaryButton}
              type="button"
              className="card-button card-primary"
              data-timer-primary=""
              onKeyDown={(event) => {
                // An Enter still held down from the name's field, or from starting, presses nothing (D-174).
                if (event.key === 'Enter' && event.repeat) {
                  event.preventDefault()
                }
              }}
              onClick={() => dispatch({ type: 'act', action: primary.action })}
            >
              {primary.label}
            </button>
          </div>
        </div>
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
function phaseNotice(phase: TimerPagePhase, details: { noAnswer: boolean; spinner: boolean }): string | null {
  switch (phase) {
    case 'ready':
      return null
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
 * The Finished list for what it is made from now (null: nothing), which also
 * knows what the list was before, so a row that joins can drop in. It follows
 * the sessions from the moment the page opens, before the list shows, and
 * starts over with the page: none drops in when you come back to it.
 */
function useFinishedList(from: FinishedFrom | null): { readonly list: FinishedListView | null; readonly onDropped: (id: string) => void } {
  const [last, setLast] = useState<FinishedListView | null>(null)
  // Worked out during the render, as React advises for state that follows props. The same list unless something changed.
  const list = finishedList(last, from)
  if (list !== last) {
    setLast(list)
  }
  return { list, onDropped: (id) => setLast((now) => (now === null ? now : rowDropped(now, id))) }
}

/** The quiet line under the card: "Finished sessions show up here.", or the streak that needs you today. */
function QuietLine({ line }: { readonly line: CardLine }) {
  return (
    <p className="timer-line">
      {line.kind === 'first_visit' ? (
        AROUND_CARD_WORDS.firstVisit
      ) : (
        <>
          <strong>{line.days}</strong>
          {` ${AROUND_CARD_WORDS.inARow}`}
        </>
      )}
    </p>
  )
}

/**
 * The Today page (spec 3.2, 6.2; handoff 4.2, 4.5, 4.13): the day's total
 * beside the title, the session on its card, one line under it when there is
 * something to say, and the day's finished sessions. The card shows only while
 * this tab runs the timer, and only once the saved timer has been read (D-88);
 * until then the page shows nothing under its title, or a spinner if reading
 * takes longer than 300 ms. In the card's place the page says when a database
 * upgrade waits for an older tab (D-88), or that another tab runs the timer,
 * with Use here (D-81). Which of these it is comes from the session log
 * (src/storage), as does the total (D-82); the line and what waits for the card
 * come from aroundCard.ts, and the list from finished.ts.
 */
export function TimerPage() {
  const { snapshot } = useTimer()
  const { view, announcement, announcementCount, loaded } = snapshot
  const storage = useSessionLog()
  const { tags, lastReadTags } = storage
  const { askForTimer } = useSessionLogActions()
  const phase = timerPagePhase(storage, loaded)
  const ready = phase === 'ready'
  // Each announcement once, even in the same words as the last (D-107).
  const spoken = useStatusRegion(ready ? announcement : '', announcementCount)
  const spinner = useShownAfter(phase === 'loading', SPINNER_AFTER_MS)
  // Use here was pressed, so focus follows into the timer when it arrives.
  const focusOnShowRef = useRef(false)

  const { message, line, sessions, cardShown } = aroundCard(storage, phase)
  // Start times as the browser writes them (D-175).
  const { list, onDropped } = useFinishedList(sessions === null ? null : { sessions, today: view.today, tags, lastReadTags, locale: undefined })
  const noAnswer = phase === 'elsewhere' && storage.tab === 'no_answer'
  const notice = phaseNotice(phase, { noAnswer, spinner })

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

  const total = headerTotal(storage.todaySeconds)

  return (
    <section className="timer" data-mode={ready ? view.mode : 'focus'} aria-labelledby="timer-heading">
      <PageHeader title={PAGE_WORDS.today} icon={<TodayIcon size={26} />} titleId="timer-heading">
        {/* All tags. Read as "1 hour 55 minutes focused", and not announced when it changes. */}
        {total !== null && (
          <p className="timer-today">
            <span aria-hidden="true">{total.text}</span>
            <span className="visually-hidden">{total.spoken}</span>
          </p>
        )}
      </PageHeader>

      {main}

      {/* A session that isn't saved (D-85), a timer that couldn't be restored (D-87), or a tab that isn't saving. Screen readers get it from the status region below, once. */}
      {message !== null && (
        <p className="timer-message" aria-hidden="true">
          {message}
        </p>
      )}
      {line !== null && <QuietLine line={line} />}
      {cardShown && list !== null && list.rows.length > 0 && <FinishedList list={list} onDropped={onDropped} />}

      {/* Always in the page, so each message is read out when it appears. */}
      {/* Changes of state only: session ended, break started, paused (spec 6.3), a preset switched (D-99), a tag chosen (D-107). */}
      <p className="visually-hidden" role="status">
        {spoken}
      </p>
      <p className="visually-hidden" role="status">
        {message ?? ''}
      </p>
      <p className="visually-hidden" role="status">
        {notice ?? ''}
      </p>
    </section>
  )
}
