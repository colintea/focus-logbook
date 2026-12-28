import { type ChangeEvent, type FocusEvent, type KeyboardEvent as ReactKeyboardEvent, type ReactNode, type Ref, type RefObject, useCallback, useEffect, useEffectEvent, useImperativeHandle, useLayoutEffect, useReducer, useRef, useState } from 'react'
import { flushSync } from 'react-dom'
import { elementOf } from '../components/elementOf.ts'
import { focusIsLost, pageTitleElement } from '../components/focus.ts'
import { TodayIcon } from '../components/icons.tsx'
import { PageHeader } from '../components/PageHeader.tsx'
import { PopOutCard, PopOutPreset } from '../popout/PopOutCard.tsx'
import { PopOutNames } from '../popout/PopOutPapers.tsx'
import { AROUND_CARD_WORDS, aroundCard, type CardLine } from '../shell/aroundCard.ts'
import { useIsBehind, usePageStatusRegion } from '../shell/behind.ts'
import { cardMessage } from '../shell/cardMessage.ts'
import { DISTRACTION_FREE_WORDS } from '../shell/distractionFree.ts'
import { PAGE_WORDS } from '../shell/pages.ts'
import { useTagsHere } from '../shell/tagsHere.ts'
import { NOTHING_SLOW, type SlowLoading } from '../shell/troubleLine.ts'
import { TroubleRow } from '../shell/TroubleRow.tsx'
import { headerTotal } from '../stats/today.ts'
import { timerPagePhase } from '../storage/sessionLog.ts'
import { useSessionLog, useSessionLogActions, useSessionLogSource } from '../storage/useSessionLog.ts'
import { actAs, actorNow } from '../timer/acting.ts'
import { hasNote } from '../timer/cardNote.ts'
import { type DotState, dotStates, formatClock, lengthName, modeName, progressLabel, sessionLabel, timerControls, upNext } from '../timer/display.ts'
import { type NotesEvent, notesStep, notesTooltip, paperShows } from '../timer/notesPaper.ts'
import { POP_OUT_WORDS, popOutDots } from '../timer/popOut.ts'
import { currentNames, type NamesEvent, namesStep, namesView } from '../timer/popOutNames.ts'
import {
  currentPanel,
  menuView,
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
import { keyTargetOf, type OpensOnToday, shortcutFor } from '../timer/shortcuts.ts'
import {
  chosenTagName,
  currentTagPicker,
  mostRows,
  runTagChoice,
  type TagPickerContext,
  type TagPickerFocus,
  tagPickerOnTimerChange,
  tagPickerView,
  tagPill,
} from '../timer/tagPicker.ts'
import { type NameContext, type NameEdit, type NameEvent, nameFieldShown, nameKey, nameStep, runNameStep, TASK_NAME_WORDS } from '../timer/taskName.ts'
import {
  type FocusTarget,
  focusOnTimerChange,
  focusToMove,
  isFocusOnTimer,
  runScreenCommand,
  type ScreenEvent,
  screenStep,
} from '../timer/timerScreen.ts'
import type { TaskTaken } from '../timer/timerStore.ts'
import { takeTaskName } from '../timer/typedText.ts'
import { useTimer } from '../timer/useTimer.ts'
import { BARE_MENU_ID, BareMenu } from './BareMenu.tsx'
import { keepToLimit } from './fieldTyping.ts'
import { FinishedList } from './FinishedList.tsx'
import { JUST_ONCE_ID, JustOnce } from './JustOnce.tsx'
import { MessageCard } from './MessageCard.tsx'
import { CardNoteField, NotesButton, NotesPaper } from './NotesPaper.tsx'
import { PresetButton, PresetPanel } from './PresetPanel.tsx'
import { reducedMotion } from './scrolling.ts'
import { TagPicker, type TagPickerHandle } from './TagPicker.tsx'
import { useCardForRows } from './useCardForRows.ts'
import { type FinishedHandle, useEscClosesRow } from './useOpenRow.ts'
import { useTagPicker } from './useTagPicker.ts'
import './TimerPage.css'

/**
 * A session's dot (handoff 4.2): filled with a check when it is done, an
 * outline in the accent for the session at hand, a grey one for the rest.
 */
function SessionDot({ state, size }: { readonly state: DotState; readonly size: 10 | 14 | 16 | 18 }) {
  return (
    <svg className="card-dot" data-state={state} width={size} height={size} viewBox="0 0 18 18" fill="none" aria-hidden="true">
      <circle cx="9" cy="9" r="7.6" strokeWidth="1.6" />
      {state === 'done' && <path d="M5.6 9.3l2.3 2.3 4.5-4.9" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />}
    </svg>
  )
}

/** The clock, the preset's name, the panel or "Just this once" has keyboard focus: each of them can go while it does. */
function presetControlWithFocus(page: Document): Element | null {
  return page.activeElement?.closest('[data-preset-control]') ?? null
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
 * task's name is next (D-186). Or nothing, but the presets have to open, with a
 * new one or without: New preset and Edit in distraction-free's menu (D-188).
 * Or what E, T or N opens, pressed on another page (D-158, D-190).
 */
export type Arriving = ({ readonly what: 'task' } & TaskTaken) | { readonly what: 'name' } | { readonly what: 'presets'; readonly add: boolean } | { readonly what: 'key'; readonly opens: OpensOnToday }

/** Work on this again put a finished session's task on the card (D-179). */
interface CardHandle {
  readonly showTask: () => void
}

/** The note slides out this long after the page started to scroll up to it, as in the prototype. */
const NOTE_AFTER_MS = 280

const NOTHING_ARRIVING: RefObject<Arriving | null> = { current: null }

interface TimerScreenProps {
  /** On its card on Today, alone in the window, in distraction-free (D-188), or on the card in the pop-out (D-189). */
  readonly layout: 'card' | 'bare' | 'popout'
  readonly notes: NotesOpen
  /** D, or Esc with nothing else open: into distraction-free, or back. Left out where there is none. */
  readonly onDistractionFree?: () => void
  /** New preset (`add`) or Edit in distraction-free's menu: to the presets on Today. */
  readonly onPresets?: (add: boolean) => void
  // Only in the pop-out:
  /** Its window. Everything that asks about the page asks that one. */
  readonly own?: Window
  /** "Not saved" and Undo, in place of the dots and the preset's name, or null (PopOut.tsx). */
  readonly stopped?: ReactNode
  // Only on Today:
  readonly focusOnShowRef?: RefObject<boolean>
  readonly handle?: Ref<CardHandle>
  /** The finished sessions under it, whose open row Esc closes first. */
  readonly finished?: RefObject<FinishedHandle | null>
  readonly arrivingRef?: RefObject<Arriving | null>
}

/**
 * The session: on its card, with the presets and the notes under it (handoff
 * 4.2 to 4.4), alone in the window (4.9; D-188), or on a card of its own in the
 * pop-out (4.12; D-189). It is one timer in three layouts. Only what is drawn
 * differs; every rule here is for all of them. The first two are never there
 * together: when one makes way for the other it goes, which finishes what
 * was being typed, and another one comes in the other place. What has to
 * outlive that is kept above it: whether the notes are open by the shell, and
 * the rest by the timer store.
 *
 * The pop-out's is there beside one of those, drawn from here into the other
 * window (PopOutProvider.tsx). Both read and change the one timer store, so a
 * letter typed in one shows in the other. What is open, where focus is and
 * which field is being typed in belongs to each. A start here closes the
 * presets there, and the other way round: that follows from the timer
 * (currentPanel, currentNames). Of the presets only the names are there
 * (popOutNames.ts), so the panel and "Just this once" are never open in it,
 * and it leaves alone what they keep in the main window.
 *
 * Display only (D-69): every rule and every word shown
 * comes from src/timer. The task name's field follows taskName.ts, the presets
 * and "Just this once" presetPanel.ts, the notes notesPaper.ts, the timer's buttons and where focus goes after a
 * step timerScreen.ts, the tag and its list tagPicker.ts (useTagPicker.ts keeps
 * it), and the shortcuts shortcuts.ts; this component renders their state, runs
 * the timer commands they return, and moves keyboard focus.
 *
 * Stop works at once. The message that offers Undo after an early stop
 * belongs to the shell (src/shell/message.ts), since it stays when another
 * page opens.
 *
 * What flies between the two layouts is marked data-flies (shell/flight.ts).
 *
 * It is in the page only while this tab runs a loaded timer (D-81, D-88).
 * Whenever it leaves, its state goes with it: an open tag picker closes
 * without applying anything (D-101), a name or a number still being typed
 * counts as finished, a new preset nobody touched goes away (D-177), and the
 * shortcuts stop listening.
 *
 * The Keyboard shortcuts setting (D-115) is read from the session log at
 * each key press, so a change in another tab applies at once.
 */
export function TimerScreen({ layout, notes, onDistractionFree, onPresets, own, stopped = null, focusOnShowRef, handle, finished, arrivingRef }: TimerScreenProps) {
  const isBare = layout === 'bare'
  const isPopOut = layout === 'popout'
  // Asked only once something happens: the tests draw this where there is no window.
  const pageNow = (): Document => (own ?? window).document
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
  // In the pop-out: whether the presets' names are out, and the latest of that.
  const [storedNames, setStoredNames] = useState(false)
  const latestNames = useRef(false)
  const presetName = useRef<HTMLButtonElement>(null)
  const presetNameField = useRef<HTMLInputElement>(null)
  const onceField = useRef<HTMLInputElement>(null)
  // In distraction-free: the preset in use in the menu, and what had focus before that opened.
  const menuPreset = useRef<HTMLButtonElement>(null)
  const beforeMenu = useRef<Element | null>(null)
  const pendingPanelFocus = useRef<Exclude<PanelFocus, 'preset_name_from_panel'> | null>(null)
  const notesButtonElement = useRef<HTMLButtonElement>(null)
  const noteField = useRef<HTMLTextAreaElement>(null)
  // Whether the notes are open, for a key that comes before React re-renders.
  const latestNotesOpen = useRef(notes.open)
  const pendingNotesFocus = useRef<'note' | 'button' | null>(null)
  // The note of the task that Work on this again put on the card is about to slide out, unless you do something first.
  const noteTimeout = useRef<number | undefined>(undefined)
  const isHere = useRef(true)
  // The N that opened the notes is still held down: its repeats aren't typed into the note.
  const openedByHeldKey = useRef(false)
  // Focus moves after a render. A name put back where it was changes nothing else, so this asks for one.
  const [, renderForFocus] = useReducer((count: number) => count + 1, 0)
  // The timer changed, and not by what you did here, with focus on one of its controls: if that goes, focus goes to the main button.
  const mayLoseFocus = useRef(false)
  const lastView = useRef(view)
  // Stands for this layout in acting.ts.
  const self = useRef(null)

  // The tags come from the session log (D-103), and which are tucked away from the shell (D-186).
  const storage = useSessionLog()
  const { getSnapshot: storageSnapshot, earlierTasks } = useSessionLogSource()
  const { isTucked } = useTagsHere()
  const tagPickerHandle = useRef<TagPickerHandle>(null)
  const pendingTagFocus = useRef<Exclude<TagPickerFocus, 'primary'> | null>(null)
  // The tag list on the card. The timer logic has the last word on a choice: during a break it refuses it.
  const tagPicker = useTagPicker({
    contextNow: () => {
      const { state: stateNow, view: viewNow } = store.getSnapshot()
      return { tags: storageSnapshot().tags, isTucked, chosen: stateNow.tagId, mode: viewNow.mode }
    },
    // A run that ended meanwhile closes the list, and the event does nothing.
    before: () => store.tick(),
    choose: (command) => runCommand(() => runTagChoice(store, command)),
    onFocus: (target) => {
      if (target === 'primary') {
        queueFocus('primary')
      } else {
        pendingTagFocus.current = target
      }
    },
    onOpenChange: (isOpen) => {
      if (isOpen) {
        dispatchPanel({ type: 'tag_list_opened' })
      }
    },
  })
  const tagContext: TagPickerContext = { tags: storage.tags, isTucked, chosen: state.tagId, mode: view.mode }
  const openPicker = currentTagPicker(tagPicker.stored, tagContext)
  // While the tags can't be read, the names last read (D-106).
  const tagName = chosenTagName(view.tagId, storage.tags, storage.lastReadTags)

  const { primary, secondary } = timerControls(view)
  const next = upNext(view, state.taskName)

  // Taken over with Use here, whose button has now left the page: focus goes
  // to Start/Pause, so the next Space starts or pauses, as after a step (D-77).
  // It is nowhere, or on the page's title since the other tab didn't answer
  // (D-176). Focus the user has moved elsewhere since is left alone.
  useEffect(() => {
    if (focusOnShowRef === undefined || !focusOnShowRef.current) {
      return
    }
    focusOnShowRef.current = false
    if (focusIsLost() || document.activeElement === pageTitleElement()) {
      primaryButton.current?.focus()
    }
  }, [focusOnShowRef])

  /** Runs a user event's own change (acting.ts). */
  function runCommand(change: () => void): void {
    actAs(store, self, change)
  }

  /**
   * Queues a focus move for after the next render, if it applies: decided
   * now, while focus is still where the user left it (D-77).
   */
  function queueFocus(target: FocusTarget | null): void {
    const move = focusToMove(target, isFocusOnTimer(pageNow().activeElement))
    if (move !== null) {
      pendingFocus.current = move
    }
  }

  /** Runs a press on the timer's buttons, or its key: the timer command, and where focus goes after the render. */
  function dispatch(event: ScreenEvent): void {
    // Catch up with the clock first, so the event meets the timer as it is right now.
    store.tick()
    const result = screenStep(event, store.getSnapshot().view)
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
      if (isPopOut) {
        dispatchNames({ type: 'notes_opened' })
      } else {
        dispatchPanel({ type: 'notes_opened' })
      }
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
    } else if (pageNow().activeElement === noteField.current) {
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
  /**
   * New preset or Edit in distraction-free's menu brought you here (D-188):
   * the presets are out, with the cursor in the new one's name, or focus on
   * the preset's name on the card.
   */
  function showPresets(add: boolean): void {
    // On something from the start, so it is never on the page's title meanwhile.
    presetName.current?.focus({ preventScroll: true })
    dispatchPanel({ type: 'toggle', by: 'press' })
    if (add) {
      dispatchPanel({ type: 'add' })
    }
  }
  // Both when it comes from another page: this one has just opened, and what takes focus is there. Before the shell
  // looks where focus went with the old page.
  const onArriving = useEffectEvent(() => {
    if (arrivingRef === undefined) {
      return
    }
    const arrived = arrivingRef.current
    if (arrived?.what === 'presets' || (arrived?.what === 'key' && arrived.opens === 'presets')) {
      // In development React runs this twice, and in between everything closes as when the page goes.
      window.setTimeout(() => {
        arrivingRef.current = arrivingRef.current === arrived ? null : arrivingRef.current
      })
      if (arrived.what === 'key') {
        dispatchPanel({ type: 'toggle', by: 'key' }) // Focus stays where it was, or goes to the title: the shell sees to that.
      } else {
        showPresets(arrived.add)
      }
      return
    }
    arrivingRef.current = null
    if (arrived === null) {
      return
    }
    if (arrived.what === 'key') {
      if (arrived.opens === 'tag_list') {
        tagPicker.open()
      } else {
        dispatchNotes({ type: 'open' })
        openedByHeldKey.current = true
      }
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
    const wasOpen = latestPanel.current.once !== null
    const result = panelStep(latestPanel.current, event, panelContextNow())
    if (!wasOpen && result.panel.once !== null) {
      beforeMenu.current = document.activeElement
    }
    setPanel(result.panel)
    if (result.panel.open) {
      window.clearTimeout(noteTimeout.current)
      if (latestNotesOpen.current) {
        dispatchNotes({ type: 'presets_opened' })
      }
    }
    if (result.focus !== 'preset_name_from_panel') {
      pendingPanelFocus.current = result.focus ?? pendingPanelFocus.current
    } else if (presetControlWithFocus(pageNow()) !== null) {
      // The panel closes: focus in it goes back to the name that opened it, and stays anywhere else (P2).
      pendingPanelFocus.current = 'preset_name'
    }
    if (pendingPanelFocus.current !== null) {
      renderForFocus()
    }
    runCommand(() => runPanelCommands(store, result.commands))
  }

  function setNames(open: boolean): void {
    latestNames.current = open
    setStoredNames(open)
  }

  /**
   * The same for the presets' names in the pop-out (D-157, D-189). It never
   * runs a step of the panel: closing that one throws away a new preset nobody
   * touched, which is in the main window.
   */
  function dispatchNames(event: NamesEvent): void {
    store.tick()
    const wasOpen = latestNames.current
    const result = namesStep(wasOpen, event, panelContextNow())
    setNames(result.open)
    if (result.open && !wasOpen && latestNotesOpen.current) {
      dispatchNotes({ type: 'presets_opened' })
    }
    if (result.focus !== 'preset_name_from_names') {
      pendingPanelFocus.current = result.focus ?? pendingPanelFocus.current
    } else if (presetControlWithFocus(pageNow()) !== null) {
      pendingPanelFocus.current = 'preset_name'
    }
    if (pendingPanelFocus.current !== null) {
      renderForFocus()
    }
    runCommand(() => runPanelCommands(store, result.commands))
  }

  /** Back to what had focus before the menu opened (D-188), or the clock if that is gone. */
  function leaveMenu(): void {
    const before = beforeMenu.current
    if (before instanceof HTMLElement && before !== document.body) {
      before.focus({ preventScroll: true })
    }
    if (before === document.body || document.activeElement !== before) {
      clockButton.current?.focus({ preventScroll: true })
    }
  }

  /** A press beside the menu closed it. That press puts focus on what it is on; if that is nothing, it goes back too. */
  function leaveMenuByPress(): void {
    dispatchPanel({ type: 'once_leave' })
    window.addEventListener('pointerup', () => window.setTimeout(() => isHere.current && focusIsLost() && leaveMenu()), { once: true })
  }

  // Another page opens, or another tab takes the timer: what is being typed finishes, and an untouched preset goes (D-177).
  // The pop-out has none, and what the store holds then is the main window's (D-189).
  const onLeavingPanel = useEffectEvent(() => {
    if (isPopOut) {
      return
    }
    const result = panelStep(latestPanel.current, { type: 'leave_page' }, panelContextNow())
    latestPanel.current = result.panel
    setStoredPanel(result.panel)
    store.holdField(null)
    runPanelCommands(store, result.commands)
  })
  // Before what comes in its place is set up: that can be the same presets, opened on Today from distraction-free.
  useLayoutEffect(() => () => onLeavingPanel(), [])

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

  // Whenever the timer changes: a change by itself (a run that ended) moves
  // focus as timerScreen.ts says, and the stored state keeps in step (a session
  // that starts closes the presets, D-177; the tag picker closes when a run ends
  // or a break comes, D-107; a start from the pop-out finishes the name being
  // typed, D-174).
  // A change made in the other window takes focus from nothing that stays (D-189).
  const onTimerChange = useEffectEvent(() => {
    const snapshotNow = store.getSnapshot()
    const after = snapshotNow.view
    const actor = actorNow(store)
    const focused = pageNow().activeElement
    if (actor === undefined) {
      queueFocus(focusOnTimerChange(lastView.current, after))
    }
    tagPicker.set(tagPickerOnTimerChange(tagPicker.now(), lastView.current, after))
    const hasStarted = lastView.current.status === 'idle' && after.status !== 'idle'
    // Decided now, while they are still in the page. A start takes them all away; a pick in the pop-out can take the
    // name you are in, or "Just this once" (D-177).
    const onPresets = presetControlWithFocus(pageNow()) !== null
    if (hasStarted && onPresets) {
      pendingFocus.current = 'primary'
    }
    mayLoseFocus.current = actor !== self && (onPresets || isFocusOnTimer(focused))
    lastView.current = after
    // The field goes with a break unless the cursor is in it. It can still be what has focus, in a window behind
    // another one: then focus goes to the main button, so it is never lost (D-174).
    if (focused !== null && focused === nameField.current && !nameFieldShown(latestNameEdit.current, after.mode)) {
      pendingFocus.current = 'primary'
    }
    const panelInStep = currentPanel(latestPanel.current, snapshotNow.state)
    if (panelInStep !== latestPanel.current) {
      setPanel(panelInStep)
    }
    if (latestNames.current && !currentNames(true, snapshotNow.state)) {
      setNames(false)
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
    } else if (target === 'clock' && isBare) {
      leaveMenu()
    } else {
      const element = { primary: primaryButton, once: onceField, menu_preset: menuPreset, clock: clockButton, preset_name: presetName }[target]
      element.current?.focus()
    }
  }

  useEffect(() => {
    const target = pendingFocus.current
    pendingFocus.current = null
    // Presets that were opened as this came into the page show only from the next render on, and what takes focus with them.
    const panelTarget = latestPanel.current === storedPanel ? pendingPanelFocus.current : null
    if (panelTarget !== null) {
      pendingPanelFocus.current = null
    }
    const lost = mayLoseFocus.current && focusIsLost(pageNow())
    mayLoseFocus.current = false
    if (target !== null || (lost && panelTarget === null)) {
      primaryButton.current?.focus()
    }
    if (panelTarget !== null) {
      movePanelFocus(panelTarget)
    }
    // So do the notes, and the tag list, that a key on another page opened (D-190).
    const notesTarget = latestNotesOpen.current === notes.open ? pendingNotesFocus.current : null
    if (notesTarget !== null) {
      pendingNotesFocus.current = null
    }
    if (notesTarget === 'button') {
      notesButtonElement.current?.focus()
    } else if (notesTarget === 'note' && noteField.current !== null) {
      // The cursor goes to the end of the text, every time (D-178). The page stays where it is, as in the prototype.
      const { length } = noteField.current.value
      noteField.current.focus({ preventScroll: true })
      noteField.current.setSelectionRange(length, length)
    }
    const tagTarget = tagPicker.isShown() ? pendingTagFocus.current : null
    if (tagTarget !== null) {
      pendingTagFocus.current = null
      tagPickerHandle.current?.focus(tagTarget)
    }
  })

  // The timer hears the keys itself wherever it is shown (D-75, D-81). On the other pages the shell does (D-190).
  const onKeyDown = useEffectEvent((event: KeyboardEvent) => {
    if (openedByHeldKey.current && event.repeat) {
      event.preventDefault()
      return
    }
    openedByHeldKey.current = false
    const { state: stateNow, view: now } = store.getSnapshot()
    const result = shortcutFor(event, {
      // Whether a minus or plus is greyed out is read from the element (D-177).
      target: keyTargetOf(elementOf(event.target)),
      presetsOpen: isPopOut ? currentNames(latestNames.current, stateNow) : currentPanel(latestPanel.current, stateNow).open,
      notesOpen: latestNotesOpen.current,
      rowOpen: finished?.current?.isOpen(),
      distractionFree: onDistractionFree === undefined ? undefined : isBare,
      menuOpen: isBare && currentPanel(latestPanel.current, stateNow).once !== null,
      tagPickerOpen: isPopOut ? undefined : tagPicker.now() === null ? false : storageSnapshot().tags === null ? 'one_line' : true,
      // As the session log has it now: another tab's change applies at once, with no reload (D-114, D-115).
      shortcutsOn: settingsInEffect(storageSnapshot()).keyboardShortcuts,
      view: now,
    })
    if (result.preventDefault) {
      event.preventDefault()
    }
    if (result.event?.type === 'open_tag_picker') {
      tagPicker.open()
    } else if (result.event?.type === 'close_tag_picker') {
      // As Esc: focus goes back to the pill.
      tagPicker.dispatch({ type: 'close', how: 'escape' })
    } else if (result.event?.type === 'toggle_presets') {
      if (isPopOut) {
        dispatchNames({ type: 'toggle', by: 'key' })
      } else {
        dispatchPanel({ type: 'toggle', by: 'key' })
      }
    } else if (result.event?.type === 'close_presets') {
      if (isPopOut) {
        dispatchNames({ type: 'close' })
      } else {
        dispatchPanel({ type: 'close' })
      }
    } else if (result.event?.type === 'toggle_notes') {
      dispatchNotes({ type: 'toggle', by: 'key' })
      openedByHeldKey.current = latestNotesOpen.current
    } else if (result.event?.type === 'close_notes') {
      dispatchNotes({ type: 'close' })
    } else if (result.event?.type === 'close_row') {
      finished?.current?.close()
    } else if (result.event?.type === 'toggle_menu') {
      dispatchPanel({ type: 'menu' })
    } else if (result.event?.type === 'close_menu') {
      dispatchPanel({ type: 'escape' })
    } else if (result.event?.type === 'toggle_distraction_free' || result.event?.type === 'leave_distraction_free') {
      onDistractionFree?.()
    } else if (result.event?.type === 'act') {
      dispatch(result.event)
    }
  })
  useEffect(() => {
    if (own === undefined) {
      window.addEventListener('keydown', onKeyDown)
      return () => window.removeEventListener('keydown', onKeyDown)
    }
    // React draws what a key did in its own window at once, but in another one only later: the next letter would be too early for the note.
    const listener = (event: KeyboardEvent): void => flushSync(() => onKeyDown(event))
    own.addEventListener('keydown', listener)
    return () => own.removeEventListener('keydown', listener)
  }, [own])

  const { once } = panel
  const { keyboardShortcuts } = settingsInEffect(storage)
  const written = hasNote(state)
  const time = formatClock(view.remainingSeconds)
  // From 100 minutes up. Only distraction-free's clock can be too wide for its window (bare.css).
  const isLong = isBare ? time.length > 5 : undefined

  let timeElement: ReactNode
  if (isPopOut) {
    // Not a button there: "Just this once" is only in the main window (D-157).
    timeElement = (
      <p className="popout-clock tabular-nums" role="timer">
        {time}
      </p>
    )
  } else if (view.status === 'idle') {
    // Before the run starts, the clock is a button that opens "Just this once" (D-150). It shows the length as you type it.
    timeElement = (
      <button
        ref={clockButton}
        type="button"
        className={isBare ? 'bare-clock tabular-nums' : 'card-clock card-clock-button tabular-nums'}
        aria-haspopup="dialog"
        aria-expanded={once !== null}
        aria-controls={once === null ? undefined : isBare ? BARE_MENU_ID : JUST_ONCE_ID}
        data-long={isLong}
        data-flies="clock"
        data-timer-control=""
        data-preset-control=""
        onMouseDown={(event) => {
          // The press that closes the box mustn't close it by taking focus first: the click would open it again.
          if (once !== null) {
            event.preventDefault()
          }
        }}
        onClick={() => dispatchPanel({ type: isBare ? 'menu' : 'clock' })}
      >
        <span className="visually-hidden">{`${lengthName(view.mode)} `}</span>
        {time}
      </button>
    )
  } else {
    // role="timer" is not a live region: screen readers aren't told every second.
    timeElement = (
      <p className={isBare ? 'bare-clock tabular-nums' : 'card-clock tabular-nums'} role="timer" data-long={isLong} data-flies="clock">
        {time}
      </p>
    )
  }

  // What both layouts have, once.
  const taskName = nameFieldShown(nameEdit, view.mode) ? (
    // Keyed, so it stays the same element, cursor and all, when the session ends while you type (D-174).
    // It isn't a timer control (data-timer-control): a step never takes focus from it (D-77).
    <input
      key="name"
      ref={attachNameField}
      className={{ card: 'card-name', bare: 'card-name bare-name', popout: 'card-name popout-name' }[layout]}
      type="text"
      aria-label={TASK_NAME_WORDS.hint}
      placeholder={TASK_NAME_WORDS.hint}
      autoComplete="off"
      enterKeyHint="done"
      data-flies="name"
      value={nameEdit?.text ?? state.taskName}
      onFocus={() => dispatchName({ type: 'focus' })}
      onChange={onNameChange}
      onKeyDown={onNameKey}
      onBlur={onNameBlur}
    />
  ) : (
    <p key="break" className={{ card: 'card-break', bare: 'card-break bare-name', popout: 'card-break popout-name' }[layout]} data-flies="name">
      {modeName(view.mode)}
    </p>
  )

  const bar = (
    <div
      className="card-bar"
      role="progressbar"
      aria-label={progressLabel(view.mode)}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(view.progress * 100)}
      data-flies="bar"
    >
      <div className="card-bar-fill" style={{ width: `${view.progress * 100}%` }} />
    </div>
  )

  const dots = dotStates(view).map((dot, index) => (
    // The dots never reorder, so their position is their identity.
    <SessionDot key={index} state={dot} size={isPopOut ? popOutDots(view).size : isBare ? 16 : 18} />
  ))

  // Notes isn't one of the timer's own controls (data-timer-control, D-77). The other two are.
  const notesButton = (
    <NotesButton
      key="notes"
      ref={notesButtonElement}
      open={notes.open}
      written={written}
      tooltip={isPopOut ? notesTooltip(keyboardShortcuts) : undefined}
      onPress={() => dispatchNotes({ type: 'toggle', by: 'press' })}
    />
  )
  // Only while there is something to stop or skip.
  const secondaryButton = secondary.enabled && (
    <button
      key="secondary"
      type="button"
      className={isBare ? 'card-button card-secondary bare-secondary' : 'card-button card-secondary'}
      data-timer-control=""
      aria-label={isPopOut && secondary.action === 'skip' ? secondary.label : undefined}
      onClick={() => dispatch({ type: 'act', action: secondary.action })}
    >
      {isPopOut && secondary.action === 'skip' ? POP_OUT_WORDS.skip : secondary.label}
    </button>
  )
  // data-timer-primary: the shell finds it after Undo.
  const primaryButtonElement = (
    <button
      key="primary"
      ref={primaryButton}
      type="button"
      className="card-button card-primary"
      data-flies="primary"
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
  )

  if (isPopOut && own !== undefined) {
    const namesOpen = currentNames(storedNames, state)
    return (
      <PopOutCard
        own={own}
        mode={view.mode}
        name={taskName}
        clock={timeElement}
        sessions={
          stopped ?? (
            <>
              <div className="card-dots" role="img" aria-label={sessionLabel(view)} data-many={popOutDots(view).many}>
                {dots}
              </div>
              <PopOutPreset
                ref={presetName}
                view={presetButton(state, keyboardShortcuts)}
                open={namesOpen}
                shown={view.status === 'idle' && view.mode === 'focus'}
                onPress={() => dispatchNames({ type: 'toggle', by: 'press' })}
              />
            </>
          )
        }
        buttons={
          <>
            {notesButton}
            {secondaryButton}
            {primaryButtonElement}
          </>
        }
        bar={bar}
        out={namesOpen ? 'names' : notes.open ? 'notes' : null}
        names={<PopOutNames names={namesView({ state, unread: storage.presetsUnread })} onPick={(presetId) => dispatchNames({ type: 'pick', presetId })} />}
        note={<CardNoteField field={noteField} holder="popout" onEscape={() => dispatchNotes({ type: 'escape' })} />}
      />
    )
  }

  const notesPaper = <NotesPaper shows={paperShows({ open: notes.open, written: written && !isBare, presetsOpen: panel.open })} field={noteField} onEscape={() => dispatchNotes({ type: 'escape' })} />

  if (isBare) {
    return (
      <section className="bare" data-mode={view.mode} aria-label={DISTRACTION_FREE_WORDS.section} tabIndex={-1}>
        {taskName}
        <div className="bare-time">
          {timeElement}
          {bar}
        </div>
        {once !== null && (
          <BareMenu
            once={once}
            view={view.mode === 'focus' ? menuView({ state, unread: storage.presetsUnread }) : null}
            isUnread={view.mode === 'focus' && storage.presetsUnread}
            field={onceField}
            presetInUse={menuPreset}
            clock={clockButton}
            onEvent={dispatchPanel}
            onPressBeside={leaveMenuByPress}
            onPresets={(add) => onPresets?.(add)}
          />
        )}
        <div className="card-dots bare-dots" role="img" aria-label={sessionLabel(view)} data-flies="dots">
          {dots}
        </div>
        <div className="bare-buttons" data-fades="">
          {notesButton}
          {primaryButtonElement}
          {secondaryButton}
        </div>
        {notesPaper}
      </section>
    )
  }

  return (
    <>
      <div className="card">
        <div className="card-top">
          {/* The name, the tag and the preset; on a break, which break it is and what comes next, in the same places. */}
          <div className="card-side">
            {taskName}
            {next === null ? (
              <div key="tag" className="card-choices">
                <TagPicker
                  ref={tagPickerHandle}
                  place="card"
                  pill={tagPill(tagName)}
                  picker={openPicker === null ? null : tagPickerView(openPicker, tagContext)}
                  most={mostRows(tagContext)}
                  onOpen={tagPicker.open}
                  onEvent={tagPicker.dispatch}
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

        {bar}

        <div className="card-foot">
          <div className="card-sessions">
            {/* The words beside them say the same, so screen readers skip the dots. */}
            <div className="card-dots" aria-hidden="true" data-flies="dots">
              {dots}
            </div>
            <p className="card-sessions-label">{sessionLabel(view)}</p>
          </div>
          {/* The main button last, which so keeps its place and its element. */}
          <div className="card-buttons">
            {notesButton}
            {secondaryButton}
            {primaryButtonElement}
          </div>
        </div>
      </div>
      <PresetPanel
        open={panel.open}
        view={panelView(panel, { state, unread: storage.presetsUnread })}
        nameField={presetNameField}
        onEvent={dispatchPanel}
      />
      {notesPaper}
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
  /** D (Shell.tsx). */
  readonly onDistractionFree?: () => void
}

const NOTES_CLOSED: NotesOpen = { open: false, set: () => undefined }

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
export function TimerPage({ slow = NOTHING_SLOW, notes = NOTES_CLOSED, arriving = NOTHING_ARRIVING, onDistractionFree }: TimerPageProps) {
  const { snapshot } = useTimer()
  const { view, announcement, announcementCount, loaded } = snapshot
  const storage = useSessionLog()
  const { tags, lastReadTags } = storage
  const { askForTimer } = useSessionLogActions()
  const phase = timerPagePhase(storage, loaded)
  const ready = phase === 'ready'
  const isBehind = useIsBehind()
  // Each announcement once, even in the same words as the last (D-107).
  const spoken = usePageStatusRegion(ready ? announcement : '', announcementCount)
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

  useEscClosesRow(finished, !ready && !isBehind)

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

      {/* Not behind distraction-free: the timer is there then. */}
      {ready && !isBehind && (
        <TimerScreen layout="card" notes={notes} onDistractionFree={onDistractionFree} focusOnShowRef={focusOnShowRef} handle={card} finished={finished} arrivingRef={arriving} />
      )}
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
