import { type ChangeEvent, type FocusEvent, type KeyboardEvent as ReactKeyboardEvent, type ReactNode, type Ref, type RefObject, useCallback, useEffect, useEffectEvent, useImperativeHandle, useLayoutEffect, useReducer, useRef, useState } from 'react'
import { focusIsLost, pageTitleElement } from '../components/focus.ts'
import { TodayIcon } from '../components/icons.tsx'
import { PageHeader } from '../components/PageHeader.tsx'
import { useStatusRegion } from '../components/useStatusRegion.ts'
import { AROUND_CARD_WORDS, aroundCard, type CardLine } from '../shell/aroundCard.ts'
import { cardMessage } from '../shell/cardMessage.ts'
import { PAGE_WORDS } from '../shell/pages.ts'
import { NOTHING_SLOW, type SlowLoading } from '../shell/troubleLine.ts'
import { TroubleRow } from '../shell/TroubleRow.tsx'
import { headerTotal } from '../stats/today.ts'
import { timerPagePhase } from '../storage/sessionLog.ts'
import { addForList } from '../storage/tagEdits.ts'
import { useSessionLog, useSessionLogActions, useSessionLogSource } from '../storage/useSessionLog.ts'
import { useTagEdits } from '../storage/useTagEdits.ts'
import { hasNote } from '../timer/cardNote.ts'
import { type DotState, dotStates, formatClock, lengthName, modeName, progressLabel, sessionLabel, timerControls, upNext } from '../timer/display.ts'
import { type NotesEvent, notesStep, paperShows } from '../timer/notesPaper.ts'
import {
  currentPanel,
  PANEL_CLOSED,
  type PanelContext,
  type PanelEvent,
  type PanelFocus,
  type PanelState,
  panelStep,
  panelView,
  presetButton,
  runPanelCommands,
} from '../timer/presetPanel.ts'
import { settingsInEffect } from '../timer/settings.ts'
import { keyTargetOf, shortcutFor } from '../timer/shortcuts.ts'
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
import { type NameContext, type NameEdit, type NameEvent, nameFieldShown, nameKey, nameStep, runNameStep, TASK_NAME_WORDS } from '../timer/taskName.ts'
import {
  type FocusTarget,
  focusOnTimerChange,
  focusToMove,
  isFocusOnTimer,
  SCREEN_AT_REST,
  runScreenCommand,
  type ScreenEvent,
  screenStep,
} from '../timer/timerScreen.ts'
import type { TaskTaken } from '../timer/timerStore.ts'
import { takeTaskName } from '../timer/typedText.ts'
import { useTimer } from '../timer/useTimer.ts'
import { keepToLimit } from './fieldTyping.ts'
import { FinishedList } from './FinishedList.tsx'
import { JUST_ONCE_ID, JustOnce } from './JustOnce.tsx'
import { MessageCard } from './MessageCard.tsx'
import { NotesButton, NotesPaper } from './NotesPaper.tsx'
import { PresetButton, PresetPanel } from './PresetPanel.tsx'
import { reducedMotion } from './scrolling.ts'
import { TagPicker, type TagPickerHandle } from './TagPicker.tsx'
import { useCardForRows } from './useCardForRows.ts'
import { type FinishedHandle, useEscClosesRow } from './useOpenRow.ts'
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

/** The clock, the preset's name, the panel or "Just this once" has keyboard focus: each of them can go while it does. */
function presetControlWithFocus(): Element | null {
  return document.activeElement?.closest('[data-preset-control]') ?? null
}

/** Whether the notes are open, kept above the page: they stay open while you visit another one (D-178). */
interface NotesOpen {
  readonly open: boolean
  readonly set: (open: boolean) => void
}

/**
 * What was put on the card on another page, which this one shows as it opens:
 * a finished session's task, by Work on this again (D-179), with whether its
 * tag was read out; or only a tag, by Start a session on its page, so the
 * task's name is next (D-186).
 */
export type Arriving = ({ readonly what: 'task' } & TaskTaken) | { readonly what: 'name' }

/** Work on this again put a finished session's task on the card (D-179). */
interface CardHandle {
  readonly showTask: () => void
}

/** The note slides out this long after the page started to scroll up to it, as in the prototype. */
const NOTE_AFTER_MS = 280

interface TimerScreenProps {
  readonly focusOnShowRef: RefObject<boolean>
  readonly notes: NotesOpen
  readonly handle: Ref<CardHandle>
  /** The finished sessions under it, whose open row Esc closes first. */
  readonly finished: RefObject<FinishedHandle | null>
  readonly arriving: RefObject<Arriving | null>
}

/**
 * The card with the session on it, and the presets and the notes under it
 * (handoff 4.2 to 4.4). Display only (D-69): every rule and every word shown
 * comes from src/timer. The task name's field follows taskName.ts, the presets
 * and "Just this once" presetPanel.ts, the notes notesPaper.ts, the timer's buttons and where focus goes after a
 * step timerScreen.ts, the tag pill and the tag picker tagPicker.ts, and the
 * shortcuts shortcuts.ts; this component renders their state, runs the timer
 * commands they return, creates a tag through the session log, and moves
 * keyboard focus.
 *
 * Stop works at once. The message that offers Undo after an early stop
 * belongs to the shell (src/shell/message.ts), since it stays when another
 * page opens.
 *
 * It is in the page only while this tab runs a loaded timer (D-81, D-88).
 * Whenever it leaves, its state goes with it: an open tag picker closes
 * without applying anything (D-101), a name or a number still being typed
 * counts as finished, a new preset nobody touched goes away (D-177), and the
 * shortcuts stop listening.
 *
 * The Keyboard shortcuts setting (D-115) is read from the session log at
 * each key press, so a change in another tab applies at once.
 *
 * The pop-out is drawn by PopOutProvider, above the pages, so it carries on
 * while another page is open. What a start or a pick in it closes here follows
 * from the timer (currentPanel).
 */
function TimerScreen({ focusOnShowRef, notes, handle, finished, arriving }: TimerScreenProps) {
  const { snapshot, store } = useTimer()
  const { state, view } = snapshot

  const clockButton = useRef<HTMLButtonElement>(null)
  const primaryButton = useRef<HTMLButtonElement>(null)
  const nameField = useRef<HTMLInputElement>(null)
  const [nameEdit, setStoredNameEdit] = useState<NameEdit | null>(null)
  // The latest state of the name's field, for a key or a timer change that comes before React re-renders.
  const latestNameEdit = useRef<NameEdit | null>(null)
  const pendingFocus = useRef<FocusTarget | null>(null)
  const [storedPanel, setStoredPanel] = useState<PanelState>(PANEL_CLOSED)
  // The latest state of the panel and "Just this once", for a key or a timer change that comes before React re-renders.
  const latestPanel = useRef<PanelState>(PANEL_CLOSED)
  const panel = currentPanel(storedPanel, state)
  const presetName = useRef<HTMLButtonElement>(null)
  const presetNameField = useRef<HTMLInputElement>(null)
  const onceField = useRef<HTMLInputElement>(null)
  const pendingPanelFocus = useRef<Exclude<PanelFocus, 'preset_name_from_panel'> | null>(null)
  const notesButtonElement = useRef<HTMLButtonElement>(null)
  const noteField = useRef<HTMLTextAreaElement>(null)
  // Whether the notes are open, for a key that comes before React re-renders.
  const latestNotesOpen = useRef(notes.open)
  const pendingNotesFocus = useRef<'note' | 'button' | null>(null)
  // The note of the task that Work on this again put on the card is about to slide out, unless you do something first.
  const noteTimeout = useRef<number | undefined>(undefined)
  // The N that opened the notes is still held down: its repeats aren't typed into the note.
  const openedByHeldKey = useRef(false)
  // Focus moves after a render. A name put back where it was changes nothing else, so this asks for one.
  const [, renderForFocus] = useReducer((count: number) => count + 1, 0)
  // The timer changed with focus on a part of the presets: if that part goes, focus goes to the main button.
  const mayLoseFocus = useRef(false)
  const lastView = useRef(view)
  // A user event's own command is running: the event already said where focus goes.
  const runningCommand = useRef(false)

  // The tags come from the session log (D-103). Its changes are followed as they happen, before
  // React re-renders, so the picker can close while focus is still inside it (D-107).
  const storage = useSessionLog()
  const log = useSessionLogSource()
  const { getSnapshot: storageSnapshot, subscribe: subscribeStorage, earlierTasks } = log
  const tagEdits = useTagEdits()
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
  // It is nowhere, or on the page's title since the other tab didn't answer
  // (D-176). Focus the user has moved elsewhere since is left alone.
  useEffect(() => {
    if (!focusOnShowRef.current) {
      return
    }
    focusOnShowRef.current = false
    if (focusIsLost() || document.activeElement === pageTitleElement()) {
      primaryButton.current?.focus()
    }
  }, [focusOnShowRef])

  /** Runs a user event's own change. One inside another, a field finished by a start, say, is still part of the first. */
  function runCommand(change: () => void): void {
    const outer = runningCommand.current
    runningCommand.current = true
    try {
      change()
    } finally {
      runningCommand.current = outer
    }
  }

  /**
   * Queues a focus move for after the next render, if it applies: decided
   * now, while focus is still where the user left it (D-77).
   */
  function queueFocus(target: FocusTarget | null): void {
    const move = focusToMove(target, isFocusOnTimer(document.activeElement))
    if (move !== null) {
      pendingFocus.current = move
    }
  }

  /** Runs a press on the timer's buttons, or its key: the timer command, and where focus goes after the render. */
  function dispatch(event: ScreenEvent): void {
    // Catch up with the clock first, so the event meets the timer as it is right now.
    store.tick()
    // Nothing is ever open here that the timer's buttons know about: only the pop-out asks before it discards (D-149).
    const result = screenStep(SCREEN_AT_REST, event, store.getSnapshot().view)
    queueFocus(result.focus)
    runCommand(() => runScreenCommand(store, result.command))
  }

  /**
   * Runs a press on the Notes button, its key, or Esc (handoff 4.4, D-178):
   * whether the notes are open next, what is read out, and where focus goes
   * after the render. Opening them closes the presets, and the other way round.
   */
  function dispatchNotes(event: NotesEvent): void {
    window.clearTimeout(noteTimeout.current)
    const result = notesStep(latestNotesOpen.current, event)
    if (result.open && !latestNotesOpen.current) {
      dispatchPanel({ type: 'notes_opened' })
    }
    if (result.open !== latestNotesOpen.current) {
      latestNotesOpen.current = result.open
      notes.set(result.open)
    }
    const { says } = result
    if (says !== null) {
      runCommand(() => store.announce(says))
    }
    if (result.focus === 'primary') {
      pendingFocus.current = 'primary'
    } else if (result.focus !== 'preset_name_from_note') {
      pendingNotesFocus.current = result.focus
    } else if (document.activeElement === noteField.current) {
      // Safari doesn't give a button focus when it is pressed, and the note can't keep it.
      pendingPanelFocus.current = 'preset_name'
    }
    renderForFocus()
  }

  /**
   * A finished session's task is on the card now (D-179): focus goes to the
   * main button and the page to its top, what is open under the card closes,
   * and the task's note slides out once it can be seen, if it has one.
   */
  function showTask(): void {
    dispatchPanel({ type: 'notes_opened' })
    dispatchNotes({ type: 'task_taken' })
    primaryButton.current?.focus({ preventScroll: true })
    window.scrollTo({ top: 0, behavior: reducedMotion() ? 'auto' : 'smooth' })
    noteTimeout.current = window.setTimeout(() => {
      if (isHere.current && hasNote(store.getSnapshot().state)) {
        dispatchNotes({ type: 'task_has_note' })
      }
    }, NOTE_AFTER_MS)
  }
  useImperativeHandle(handle, () => ({ showTask }))
  /**
   * A tag's page started a session (D-186): the cursor goes in the task's name,
   * and notes that were open close, as in the prototype.
   */
  function askForName(): void {
    dispatchNotes({ type: 'task_taken' })
    nameField.current?.focus({ preventScroll: true })
  }
  /**
   * The tag that came onto the card on another page is said again here: the
   * region that reads it out has only just come with this page, and what it
   * holds from the start isn't read.
   */
  function sayTagAgain(): void {
    runCommand(() => store.announce(store.getSnapshot().announcement))
  }
  // Both when it comes from another page: this one has just opened, and what takes focus is there. Before the shell
  // looks where focus went with the old page.
  const onArriving = useEffectEvent(() => {
    const arrived = arriving.current
    arriving.current = null
    if (arrived === null) {
      return
    }
    if (arrived.what === 'task') {
      showTask()
    } else {
      askForName()
    }
    // With the tag that was on the card already nothing was said, and what was said before that isn't repeated.
    if (arrived.what === 'name' || arrived.tagSaid) {
      sayTagAgain()
    }
  })
  useLayoutEffect(() => onArriving(), [])
  // Not cleared as the page goes, but asked for then: in development React runs each effect twice, and would clear it.
  const isHere = useRef(true)
  useEffect(() => {
    isHere.current = true
    return () => {
      isHere.current = false
    }
  }, [])

  /** The timer and the presets as the panel sees them right now. */
  function panelContextNow(): PanelContext {
    return { state: store.getSnapshot().state, unread: storageSnapshot().presetsUnread }
  }

  function setPanel(next: PanelState): void {
    if (next !== latestPanel.current) {
      latestPanel.current = next
      setStoredPanel(next)
    }
    // While something is being typed the store can finish it, before anything that ends the edit (D-177).
    store.holdField(next.field === null && next.once === null ? null : () => dispatchPanel({ type: 'finish' }))
  }

  /**
   * Runs a press or a key on the preset's name, in the panel, on the clock or
   * in "Just this once" (D-150, D-177): what is open next, the changes to the
   * presets and the timer, and where focus goes after the render. The timer
   * logic has the last word on a change (D-90).
   */
  function dispatchPanel(event: PanelEvent): void {
    store.tick()
    const result = panelStep(latestPanel.current, event, panelContextNow())
    setPanel(result.panel)
    if (result.panel.open) {
      window.clearTimeout(noteTimeout.current)
      if (latestNotesOpen.current) {
        dispatchNotes({ type: 'presets_opened' })
      }
    }
    if (result.focus !== 'preset_name_from_panel') {
      pendingPanelFocus.current = result.focus ?? pendingPanelFocus.current
    } else if (presetControlWithFocus() !== null) {
      // The panel closes: focus in it goes back to the name that opened it, and stays anywhere else (P2).
      pendingPanelFocus.current = 'preset_name'
    }
    if (pendingPanelFocus.current !== null) {
      renderForFocus()
    }
    runCommand(() => runPanelCommands(store, result.commands))
  }

  // Another page opens, or another tab takes the timer: what is being typed finishes, and an untouched preset goes (D-177).
  const onLeavingPanel = useEffectEvent(() => {
    const result = panelStep(latestPanel.current, { type: 'leave_page' }, panelContextNow())
    latestPanel.current = result.panel
    store.holdField(null)
    runPanelCommands(store, result.commands)
  })
  useEffect(() => () => onLeavingPanel(), [])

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
    runNameStep(store, result, earlierTasks())
  }

  // A full name takes no more, and keeps its end (D-178): asked before the browser changes the field.
  const attachNameField = useCallback((field: HTMLInputElement) => {
    nameField.current = field
    const stop = keepToLimit(field, takeTaskName)
    return () => {
      nameField.current = null
      stop()
    }
  }, [])

  function onNameChange({ target }: ChangeEvent<HTMLInputElement>): void {
    const before = latestNameEdit.current?.text ?? store.getSnapshot().state.taskName
    const { text, caret } = takeTaskName(before, target.value, target.selectionStart ?? undefined)
    if (text !== target.value) {
      // Where the field couldn't ask before, a word that was composed, say: cut to its length here, with the cursor where it was.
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
    runNameStep(store, result, earlierTasks())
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
      runCommand(() => runTagChoice(store, command))
    } else if (command?.type === 'create') {
      void addForList(tagEdits, log, command.name).then((created) => dispatchTag({ type: 'created', session: command.session, result: created }))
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
  // focus as timerScreen.ts says, and the stored state keeps in step (a session
  // that starts closes the presets, D-177; the tag picker closes when a run ends
  // or a break comes, D-107; a start from the pop-out finishes the name being
  // typed, D-174).
  const onTimerChange = useEffectEvent(() => {
    const snapshotNow = store.getSnapshot()
    const after = snapshotNow.view
    if (!runningCommand.current) {
      queueFocus(focusOnTimerChange(SCREEN_AT_REST, lastView.current, after))
    }
    setTagPicker(tagPickerOnTimerChange(latestTagPicker.current, lastView.current, after))
    const hasStarted = lastView.current.status === 'idle' && after.status !== 'idle'
    // Decided now, while they are still in the page. A start takes them all away; a pick in the pop-out can take the
    // name you are in, or "Just this once" (D-177).
    const onPresets = presetControlWithFocus() !== null
    if (hasStarted && onPresets) {
      pendingFocus.current = 'primary'
    }
    mayLoseFocus.current = onPresets && !runningCommand.current
    lastView.current = after
    // The field goes with a break unless the cursor is in it. It can still be what has focus, in a window behind
    // another one: then focus goes to the main button, so it is never lost (D-174).
    if (document.activeElement !== null && document.activeElement === nameField.current && !nameFieldShown(latestNameEdit.current, after.mode)) {
      pendingFocus.current = 'primary'
    }
    const panelInStep = currentPanel(latestPanel.current, snapshotNow.state)
    if (panelInStep !== latestPanel.current) {
      setPanel(panelInStep)
    }
    if (hasStarted && latestNameEdit.current !== null) {
      dispatchName({ type: 'started' })
    }
  })
  useEffect(() => store.subscribe(() => onTimerChange()), [store])

  function movePanelFocus(target: Exclude<PanelFocus, 'preset_name_from_panel'>): void {
    if (target === 'name') {
      // A new preset: its name is selected, so what you type takes its place.
      presetNameField.current?.focus()
      presetNameField.current?.select()
    } else {
      const element = { primary: primaryButton, once: onceField, clock: clockButton, preset_name: presetName }[target]
      element.current?.focus()
    }
  }

  useEffect(() => {
    const target = pendingFocus.current
    pendingFocus.current = null
    const panelTarget = pendingPanelFocus.current
    pendingPanelFocus.current = null
    const lost = mayLoseFocus.current && focusIsLost()
    mayLoseFocus.current = false
    if (target !== null || (lost && panelTarget === null)) {
      primaryButton.current?.focus()
    }
    if (panelTarget !== null) {
      movePanelFocus(panelTarget)
    }
    const notesTarget = pendingNotesFocus.current
    pendingNotesFocus.current = null
    if (notesTarget === 'button') {
      notesButtonElement.current?.focus()
    } else if (notesTarget === 'note' && noteField.current !== null) {
      // The cursor goes to the end of the text, every time (D-178). The page stays where it is, as in the prototype.
      const { length } = noteField.current.value
      noteField.current.focus({ preventScroll: true })
      noteField.current.setSelectionRange(length, length)
    }
    const tagTarget = pendingTagFocus.current
    pendingTagFocus.current = null
    if (tagTarget !== null) {
      tagPickerHandle.current?.focus(tagTarget)
    }
  })

  // Shortcuts work while the timer is shown on this page, and only then (D-75, D-81).
  const onKeyDown = useEffectEvent((event: KeyboardEvent) => {
    if (openedByHeldKey.current && event.repeat) {
      event.preventDefault()
      return
    }
    openedByHeldKey.current = false
    const { state: stateNow, view: now } = store.getSnapshot()
    const result = shortcutFor(event, {
      // Whether a minus or plus is greyed out is read from the element (D-177).
      target: keyTargetOf(event.target instanceof HTMLElement ? event.target : null),
      // Only the pop-out asks before it discards (D-149).
      promptOpen: false,
      presetsOpen: currentPanel(latestPanel.current, stateNow).open,
      notesOpen: latestNotesOpen.current,
      rowOpen: finished.current?.isOpen(),
      tagPickerOpen: currentTagPicker(latestTagPicker.current, tagContextNow()) === null ? false : latestTags.current === null ? 'one_line' : true,
      // As the session log has it now: another tab's change applies at once, with no reload (D-114, D-115).
      shortcutsOn: settingsInEffect(storageSnapshot()).keyboardShortcuts,
      view: now,
    })
    if (result.preventDefault) {
      event.preventDefault()
    }
    if (result.event?.type === 'open_tag_picker') {
      openTagPicker()
    } else if (result.event?.type === 'close_tag_picker') {
      // As Esc: focus goes back to the pill.
      dispatchTag({ type: 'close', how: 'escape' })
    } else if (result.event?.type === 'toggle_presets') {
      dispatchPanel({ type: 'toggle', by: 'key' })
    } else if (result.event?.type === 'close_presets') {
      dispatchPanel({ type: 'close' })
    } else if (result.event?.type === 'toggle_notes') {
      dispatchNotes({ type: 'toggle', by: 'key' })
      openedByHeldKey.current = latestNotesOpen.current
    } else if (result.event?.type === 'close_notes') {
      dispatchNotes({ type: 'close' })
    } else if (result.event?.type === 'close_row') {
      finished.current?.close()
    } else if (result.event !== null) {
      dispatch(result.event)
    }
  })
  useEffect(() => {
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [])

  const { once } = panel
  const { keyboardShortcuts } = settingsInEffect(storage)
  const written = hasNote(state)
  const time = formatClock(view.remainingSeconds)

  let timeElement: ReactNode
  if (view.status === 'idle') {
    // Before the run starts, the clock is a button that opens "Just this once" (D-150). It shows the length as you type it.
    timeElement = (
      <button
        ref={clockButton}
        type="button"
        className="card-clock card-clock-button tabular-nums"
        aria-haspopup="dialog"
        aria-expanded={once !== null}
        aria-controls={once !== null ? JUST_ONCE_ID : undefined}
        data-timer-control=""
        data-preset-control=""
        onMouseDown={(event) => {
          // The press that closes the box mustn't close it by taking focus first: the click would open it again.
          if (once !== null) {
            event.preventDefault()
          }
        }}
        onClick={() => dispatchPanel({ type: 'clock' })}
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
      <div className="card">
        <div className="card-top">
          {/* The name, the tag and the preset; on a break, which break it is and what comes next, in the same places. */}
          <div className="card-side">
            {nameFieldShown(nameEdit, view.mode) ? (
              // Keyed, so it stays the same element, cursor and all, when the session ends while you type (D-174).
              // It isn't a timer control (data-timer-control): a step never takes focus from it (D-77).
              <input
                key="name"
                ref={attachNameField}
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
              <div key="tag" className="card-choices">
                <TagPicker
                  ref={tagPickerHandle}
                  pill={tagPill(tagName)}
                  picker={tagPicker === null ? null : tagPickerView(tagPicker, tagContext)}
                  onOpen={openTagPicker}
                  onEvent={dispatchTag}
                />
                <PresetButton
                  ref={presetName}
                  view={presetButton(state, keyboardShortcuts)}
                  open={panel.open}
                  shown={view.status === 'idle'}
                  onPress={() => dispatchPanel({ type: 'toggle', by: 'press' })}
                />
              </div>
            ) : (
              <p key="next" className="card-next">
                {next}
              </p>
            )}
          </div>
          {timeElement}
        </div>

        {once !== null && <JustOnce mode={once.mode} text={once.text} field={onceField} clock={clockButton} onEvent={dispatchPanel} />}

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
          {/* The two at the right are the timer's own controls (data-timer-control, D-77). Notes isn't. */}
          <div className="card-buttons">
            <NotesButton
              key="notes"
              ref={notesButtonElement}
              open={notes.open}
              written={written}
              onPress={() => dispatchNotes({ type: 'toggle', by: 'press' })}
            />
            {/* Only while there is something to stop or skip. Before the main button, which so keeps its place and its element. */}
            {secondary.enabled && (
              <button key="secondary" type="button" className="card-button card-secondary" data-timer-control="" onClick={() => dispatch({ type: 'act', action: secondary.action })}>
                {secondary.label}
              </button>
            )}
            {/* data-timer-primary: the shell finds it after Undo. */}
            <button
              key="primary"
              ref={primaryButton}
              type="button"
              className="card-button card-primary"
              data-timer-control=""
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
      <PresetPanel
        open={panel.open}
        view={panelView(panel, { state, unread: storage.presetsUnread })}
        nameField={presetNameField}
        onEvent={dispatchPanel}
      />
      <NotesPaper shows={paperShows({ open: notes.open, written, presetsOpen: panel.open })} field={noteField} onEscape={() => dispatchNotes({ type: 'escape' })} />
    </>
  )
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

export interface TimerPageProps {
  /** What has been loading for more than half a second (Shell.tsx). */
  readonly slow?: SlowLoading
  /** Whether the notes are open, and what changes it (Shell.tsx). */
  readonly notes?: NotesOpen
  /** What was put on the card before this page opened (Shell.tsx). The card shows it, once. */
  readonly arriving?: RefObject<Arriving | null>
}

const NOTES_CLOSED: NotesOpen = { open: false, set: () => undefined }
const NOTHING_ARRIVING: RefObject<Arriving | null> = { current: null }

/**
 * The Today page (spec 3.2, 6.2; handoff 4.2, 4.5, 4.13, 4.15): the day's
 * total beside the title, the session on its card, one line under it when
 * there is something to say, and the day's finished sessions. The card shows
 * only while this tab runs the timer, and only once the saved timer has been
 * read (D-88); in a tab that doesn't run it, a message takes its place (D-81,
 * D-95, D-163). Which of these it is comes from the session log (src/storage),
 * as does the total (D-82); the message comes from cardMessage.ts, the line
 * and what waits for the card from aroundCard.ts, and the list from
 * finished.ts. The shell reads the message and the line out.
 */
export function TimerPage({ slow = NOTHING_SLOW, notes = NOTES_CLOSED, arriving = NOTHING_ARRIVING }: TimerPageProps) {
  const { snapshot } = useTimer()
  const { view, announcement, announcementCount, loaded } = snapshot
  const storage = useSessionLog()
  const { tags, lastReadTags } = storage
  const { askForTimer } = useSessionLogActions()
  const phase = timerPagePhase(storage, loaded)
  const ready = phase === 'ready'
  // Each announcement once, even in the same words as the last (D-107).
  const spoken = useStatusRegion(ready ? announcement : '', announcementCount)
  // Use here was pressed, or left the page with focus on it, so focus follows into the timer when it arrives.
  const focusOnShowRef = useRef(false)

  const { trouble, line, sessions, totalShown, cardShown } = aroundCard(storage, phase, slow)
  const card = useRef<CardHandle>(null)
  const finished = useRef<FinishedHandle>(null)
  const rowCard = useCardForRows()
  const message = cardMessage(phase, storage.tab)
  const total = totalShown ? headerTotal(storage.todaySeconds) : null

  function onUseHere(): void {
    focusOnShowRef.current = true
    askForTimer()
  }

  useEscClosesRow(finished, !ready)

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

      {ready && <TimerScreen focusOnShowRef={focusOnShowRef} notes={notes} handle={card} finished={finished} arriving={arriving} />}
      {message !== null && <MessageCard message={message} onUseHere={onUseHere} focusOnShowRef={focusOnShowRef} />}

      <TroubleRow line={trouble} />
      {line !== null && <QuietLine line={line} />}
      {/* Start times as the browser writes them (D-175). */}
      <FinishedList
        ref={finished}
        from={{ sessions, today: view.today, tags, lastReadTags, locale: undefined }}
        shown={cardShown}
        card={rowCard}
        onAgain={() => card.current?.showTask()}
      />

      {/* Always in the page, so each message is read out when it appears. */}
      {/* Changes of state only: session ended, break started, paused (spec 6.3), a preset picked or its number changed (D-177), a tag chosen (D-107), the notes closed with a key (D-178). */}
      <p className="visually-hidden" role="status">
        {spoken}
      </p>
    </section>
  )
}
