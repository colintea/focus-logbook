/**
 * The tag pill below the time and the tag picker it opens (spec 6.2; D-101,
 * D-105 to D-107): what the pill says, which rows the picker lists, where the
 * highlight is, what the Create row says, what each key does, and where
 * keyboard focus goes.
 *
 * A pure reducer, like timerScreen.ts and presetScreen.ts, so these rules are
 * tested here and the screen stays thin (D-69): each user event gives the
 * picker's next state, the change to make, if any, and where focus goes. The
 * screen renders what tagPickerView returns, chooses the tag on the timer
 * store (runTagChoice) and creates a tag through the session log. Every word
 * the pill and the picker show is here or in tags.ts.
 *
 * The picker only offers what the rules allow; the timer logic has the last
 * word on a choice (setTag refuses a break, or a tag no longer in use), and
 * the session log on a new tag (checked inside the database, D-103).
 */

import { NAME_MAX_CHARACTERS, nameIncludes, nameLength, sameName, trimName } from './names.ts'
import { MAX_TAGS, type Tag, TAG_WORDS, tagInUse } from './tags.ts'
import type { TimerView } from './timer.ts'
import type { TimerStore } from './timerStore.ts'
import type { TimerMode } from './validation.ts'

/** The words of the pill and the picker (D-101, D-106 to D-108). The messages are TAG_WORDS'. */
export const TAG_PICKER_WORDS = {
  /** The pill with no tag chosen, and its accessible name: the same words, so a speech-control user can say them (D-108). */
  addTag: 'Add tag',
  /** A chosen tag whose name was never read (D-106). */
  unknownTag: 'Tag',
  /** The picker's accessible name, as in the mockup. */
  dialog: 'Choose a tag',
  /** The field's placeholder and accessible name. */
  field: 'Find or create a tag',
  /** The list's accessible name, as in the mockup. */
  list: 'Tags',
  noTag: 'No tag',
  /** Read after the current choice's name, which the eye gets from the check: "AZ-104 study, current". */
  current: 'current',
  /** All the picker shows while the tags can't be read (D-106). */
  unreadable: "Tags can't be changed in this tab right now.",
  /** T in the footer (D-75, D-101). */
  shortcut: 'Tag',
} as const

/** The chosen pill's accessible name (D-101): "Tag: AZ-104 study. Change tag". */
export function pillName(name: string): string {
  return `Tag: ${name}. Change tag`
}

/** The Create row (D-101): Create tag “Spanish”, with the name as it will be kept (the spaces at its ends removed). */
export function createLabel(name: string): string {
  return `Create tag “${trimName(name)}”`
}

/** The current choice's accessible name in the list: "AZ-104 study, current" (the eye gets it from the check). */
export function currentRowName(label: string): string {
  return `${label}, ${TAG_PICKER_WORDS.current}`
}

/** What screen readers hear after a pick or a create (D-107): "AZ-104 study chosen", or "No tag chosen". */
export function chosenAnnouncement(name: string | null): string {
  return name === null ? `${TAG_PICKER_WORDS.noTag} chosen` : `${name} chosen`
}

// --- The names shown (D-106) ----------------------------------------------

/**
 * The chosen tag's name, for the pill and the Up next line, or null for no
 * tag. From the tags in use; while they can't be read (null), from the last
 * list the session log read successfully, for display only (D-106); a tag
 * that isn't in the list shown, as when the first read failed, is "Tag".
 * Nothing chooses or checks with `lastRead`: setTag and the drop rule use
 * only a fresh read (D-103).
 */
export function chosenTagName(tagId: string | null, tags: readonly Tag[] | null, lastRead: readonly Tag[] | null): string | null {
  if (tagId === null) {
    return null
  }
  return tagInUse(tags ?? lastRead ?? [], tagId)?.name ?? TAG_PICKER_WORDS.unknownTag
}

/** What the pill below the time shows (D-101). */
export interface TagPillView {
  /** A tag is chosen: the soft filled pill. Otherwise the quiet "Add tag". */
  readonly chosen: boolean
  /** "AZ-104 study", "Tag" or "Add tag". */
  readonly text: string
  /**
   * Its accessible name, which always contains `text` (WCAG 2.5.3, Label in
   * Name; D-108): "Tag: AZ-104 study. Change tag", or "Add tag".
   */
  readonly name: string
}

/** The pill for the chosen tag's name (chosenTagName), or null for no tag. */
export function tagPill(name: string | null): TagPillView {
  return name === null
    ? { chosen: false, text: TAG_PICKER_WORDS.addTag, name: TAG_PICKER_WORDS.addTag }
    : { chosen: true, text: name, name: pillName(name) }
}

// --- The picker ------------------------------------------------------------

/** The "No tag" row's key. A tag row's key is its ID. */
export const NO_TAG_KEY = 'none'
/** The Create row's key. */
export const CREATE_KEY = 'create'

/** The picker while it is open. */
export interface TagPicker {
  /** Which opening this is, numbered by the screen, so a create's result finds the picker it came from. */
  readonly session: number
  /**
   * It opened while the tags could be read, with its field and list; it
   * closes if they stop being readable (D-101: the tab went out of date).
   * False: it opened with only the D-106 message.
   */
  readonly readable: boolean
  /** The field as typed. */
  readonly text: string
  /** The highlighted row's key. */
  readonly highlight: string
  /** Why the last create didn't happen, shown in the Create row until the next edit (D-105, D-107). */
  readonly createProblem: string | null
  /**
   * How many creates haven't happened since the picker opened: the count of
   * its status region's announcements, so a retry that fails the same way is
   * read out again (D-109, statusRegion.ts).
   */
  readonly problems: number
  /** A create is under way: keys and presses wait for its result. */
  readonly creating: boolean
}

/** What the picker needs from the timer and the session log. */
export interface TagPickerContext {
  /** The tags in use, A–Z (the session log's snapshot), or null while they can't be read (D-103). */
  readonly tags: readonly Tag[] | null
  /** The chosen tag's ID (the timer's), or null for no tag. */
  readonly chosen: string | null
  /** The picker works during focus only (D-101). */
  readonly mode: TimerMode
}

export type TagPickerRowKind = 'none' | 'tag' | 'create'

export interface TagPickerRow {
  /** NO_TAG_KEY, the tag's ID, or CREATE_KEY. */
  readonly key: string
  readonly kind: TagPickerRowKind
  /** "No tag", the tag's name, Create tag “…”, or the message the Create row shows instead. */
  readonly label: string
  /** The tag a press chooses: null for "No tag" (and for the Create row, which creates one). */
  readonly tagId: string | null
  /** The current choice: it shows the check. */
  readonly current: boolean
  /** The Create row shows a message instead of Create tag “…”. */
  readonly message: boolean
  /** Enter or a press does nothing: the Create row at 30 tags or over 24 characters. */
  readonly inert: boolean
  /** The keyboard's row (aria-activedescendant), tinted. */
  readonly highlighted: boolean
}

/** What the picker shows. */
export interface TagPickerView {
  /** The tags can't be read: only the D-106 message, no field and no list. */
  readonly unreadable: boolean
  readonly text: string
  readonly rows: readonly TagPickerRow[]
  /** The highlighted row's key, or null with no rows. */
  readonly highlight: string | null
  /** What the picker's polite status region reads out: why a create didn't happen (D-105); empty otherwise. */
  readonly status: string
  /** How many times it has said why: the same words with a higher count are read out again (D-109). */
  readonly statusCount: number
}

/** The row the highlight starts on with nothing typed: the current choice, "No tag" if none (D-107). */
function currentKey(context: TagPickerContext): string {
  return context.chosen === null ? NO_TAG_KEY : context.chosen
}

/** The Create row for a typed name that matches no tag exactly (D-101, D-105). */
function createRow(typed: string, tags: readonly Tag[], problem: string | null): Omit<TagPickerRow, 'highlighted'> {
  const row = { key: CREATE_KEY, kind: 'create', tagId: null, current: false } as const
  // The limit before the name, as addTag checks them (D-102).
  if (tags.length >= MAX_TAGS) {
    return { ...row, label: TAG_WORDS.tooMany, message: true, inert: true }
  }
  if (nameLength(typed) > NAME_MAX_CHARACTERS) {
    return { ...row, label: TAG_WORDS.nameTooLong, message: true, inert: true }
  }
  if (problem !== null) {
    // Enter tries again (D-105: the message goes away at the next edit or try).
    return { ...row, label: problem, message: true, inert: false }
  }
  return { ...row, label: createLabel(typed), message: false, inert: false }
}

/**
 * The rows, before the highlight (D-101): with nothing typed, "No tag" and
 * the tags A–Z; while typing, the tags whose name contains the text, ignoring
 * case (names.ts), then the Create row if no tag has exactly that name. None
 * while the tags can't be read (D-106).
 */
function rowsOf(text: string, problem: string | null, context: TagPickerContext): Omit<TagPickerRow, 'highlighted'>[] {
  const { tags, chosen } = context
  if (tags === null) {
    return []
  }
  const typed = trimName(text)
  const tagRow = (tag: Tag): Omit<TagPickerRow, 'highlighted'> => ({
    key: tag.id,
    kind: 'tag',
    label: tag.name,
    tagId: tag.id,
    current: tag.id === chosen,
    message: false,
    inert: false,
  })
  if (typed === '') {
    const noTag = {
      key: NO_TAG_KEY,
      kind: 'none',
      label: TAG_PICKER_WORDS.noTag,
      tagId: null,
      current: chosen === null,
      message: false,
      inert: false,
    } as const
    return [noTag, ...tags.map(tagRow)]
  }
  const rows = tags.filter((tag) => nameIncludes(tag.name, typed)).map(tagRow)
  if (!tags.some((tag) => sameName(tag.name, typed))) {
    rows.push(createRow(typed, tags, problem))
  }
  return rows
}

/** The highlight as it stands with these rows: the stored one, or the first row if that row has gone (D-107). */
function highlightIn(rows: readonly { readonly key: string }[], highlight: string): string | null {
  if (rows.some((row) => row.key === highlight)) {
    return highlight
  }
  return rows.at(0)?.key ?? null
}

/** What the open picker shows for the tags and the timer as they are now. */
export function tagPickerView(picker: TagPicker, context: TagPickerContext): TagPickerView {
  const rows = rowsOf(picker.text, picker.createProblem, context)
  const highlight = highlightIn(rows, picker.highlight)
  return {
    unreadable: context.tags === null,
    text: picker.text,
    rows: rows.map((row) => ({ ...row, highlighted: row.key === highlight })),
    highlight,
    status: context.tags === null ? '' : (picker.createProblem ?? ''),
    statusCount: picker.problems,
  }
}

/**
 * The picker as it stands now (D-101, D-106, D-107): closed during a break,
 * and closed if it opened with the list and the tags can no longer be read
 * (the tab went out of date); otherwise open, its highlight moved to the
 * first row if its row has gone (another tab changed the tags).
 */
export function currentTagPicker(picker: TagPicker | null, context: TagPickerContext): TagPicker | null {
  if (picker === null || context.mode !== 'focus' || (picker.readable && context.tags === null)) {
    return null
  }
  if (context.tags === null) {
    return picker
  }
  const highlight = highlightIn(rowsOf(picker.text, picker.createProblem, context), picker.highlight)
  return highlight === null || highlight === picker.highlight ? picker : { ...picker, highlight }
}

/**
 * The picker after the timer changed by itself (D-107): it closes with no
 * change when a run ends (a session reaching zero or auto-ending) or a break
 * comes. Where focus goes then is timerScreen.ts's focusOnTimerChange.
 */
export function tagPickerOnTimerChange(
  picker: TagPicker | null,
  before: Pick<TimerView, 'status'>,
  after: Pick<TimerView, 'mode' | 'status'>,
): TagPicker | null {
  if (picker === null) {
    return null
  }
  const runEnded = before.status !== 'idle' && after.status === 'idle'
  return runEnded || after.mode !== 'focus' ? null : picker
}

/** What became of a create, as the session log reports it (its TagChangeResult). */
export type TagCreateResult =
  | { readonly type: 'applied'; readonly tag: Tag }
  | { readonly type: 'refused'; readonly message: string }
  | { readonly type: 'failed' }

export type TagPickerEvent =
  /** A press on the pill, or T. `session` numbers this opening. */
  | { readonly type: 'open'; readonly session: number }
  | { readonly type: 'text'; readonly text: string }
  /** Down (1) or Up (-1). */
  | { readonly type: 'move'; readonly by: 1 | -1 }
  | { readonly type: 'enter' }
  /** A press on a row. */
  | { readonly type: 'pick'; readonly key: string }
  /** Esc, Tab or Shift+Tab, or a press outside the picker (whose click it swallows, so it does nothing else). */
  | { readonly type: 'close'; readonly how: 'escape' | 'tab' | 'outside' }
  /** A create the picker asked for has settled. */
  | { readonly type: 'created'; readonly session: number; readonly result: TagCreateResult }

export type TagPickerCommand =
  /** Choose the tag, or no tag (null), with what screen readers hear once it is applied (D-107). */
  | { readonly type: 'choose'; readonly tagId: string | null; readonly announcement: string }
  /** Add a tag with this name (the session log checks it inside the database, D-103); `session` is the picker's. */
  | { readonly type: 'create'; readonly name: string; readonly session: number }

/**
 * Where keyboard focus goes (D-101, D-107): the field when the picker opens
 * (the picker itself when it shows only the D-106 message), the pill after
 * Esc, Tab or Shift+Tab, and Start/Pause after a pick or a create, so the
 * next Space starts or pauses. After a press outside it stays where the
 * press put it.
 */
export type TagPickerFocus = 'field' | 'picker' | 'pill' | 'primary'

export interface TagPickerStep {
  readonly picker: TagPicker | null
  readonly command: TagPickerCommand | null
  readonly focus: TagPickerFocus | null
}

function step(picker: TagPicker | null, command: TagPickerCommand | null = null, focus: TagPickerFocus | null = null): TagPickerStep {
  return { picker, command, focus }
}

/** A press, or Enter, on a row. */
function onRow(picker: TagPicker, row: TagPickerRow): TagPickerStep {
  if (row.inert) {
    return step({ ...picker, highlight: row.key })
  }
  if (row.kind === 'create') {
    const name = trimName(picker.text)
    return step({ ...picker, highlight: row.key, creating: true }, { type: 'create', name, session: picker.session })
  }
  // Applies at once (D-09) and moves focus to Start/Pause, so the next Space starts or pauses (D-101).
  const announcement = chosenAnnouncement(row.kind === 'tag' ? row.label : null)
  return step(null, { type: 'choose', tagId: row.tagId, announcement }, 'primary')
}

/**
 * The picker's next state after a user event, the change to make and where
 * focus goes (D-101, D-105 to D-107).
 */
export function tagPickerStep(previous: TagPicker | null, event: TagPickerEvent, context: TagPickerContext): TagPickerStep {
  const picker = currentTagPicker(previous, context)

  if (event.type === 'created') {
    return onCreated(picker, event)
  }
  if (event.type === 'open') {
    // During focus only, ready, running or paused (D-101); a press on the pill while it is open closes it as a press outside.
    if (picker !== null || context.mode !== 'focus') {
      return step(picker)
    }
    const readable = context.tags !== null
    const opened: TagPicker = {
      session: event.session,
      readable,
      text: '',
      highlight: currentKey(context),
      createProblem: null,
      problems: 0,
      creating: false,
    }
    return step(currentTagPicker(opened, context), null, readable ? 'field' : 'picker')
  }
  if (picker === null) {
    return step(null)
  }
  if (event.type === 'close') {
    // No change (D-107). Esc, Tab and Shift+Tab put focus back on the pill; a press outside leaves it where it went.
    return step(null, null, event.how === 'outside' ? null : 'pill')
  }
  // Nothing to edit or pick while the tags can't be read (D-106), or while a create is under way.
  const view = tagPickerView(picker, context)
  if (view.unreadable || picker.creating) {
    return step(picker)
  }
  switch (event.type) {
    case 'text': {
      // Typing puts the Create row back to Create (D-105) and the highlight on the first match, or on Create
      // when nothing matches; with the field emptied, back on the current choice (D-107).
      const edited: TagPicker = { ...picker, text: event.text, createProblem: null }
      const rows = rowsOf(event.text, null, context)
      const highlight = trimName(event.text) === '' ? currentKey(context) : (rows.at(0)?.key ?? CREATE_KEY)
      return step({ ...edited, highlight: highlightIn(rows, highlight) ?? highlight })
    }
    case 'move': {
      const index = view.rows.findIndex((row) => row.highlighted)
      const next = view.rows.at(Math.min(Math.max(index + event.by, 0), view.rows.length - 1))
      return next === undefined ? step(picker) : step({ ...picker, highlight: next.key })
    }
    case 'enter': {
      const row = view.rows.find((item) => item.highlighted)
      return row === undefined ? step(picker) : onRow(picker, row)
    }
    case 'pick': {
      const row = view.rows.find((item) => item.key === event.key)
      return row === undefined ? step(picker) : onRow(picker, row)
    }
  }
}

/**
 * A create has settled (D-105, D-107). A new tag is then chosen, wherever the
 * picker is by now: the timer logic refuses it if the timer has moved to a
 * break in between, and the tag stays added. If the picker it came from is
 * still open, it closes and focus goes to Start/Pause. A refusal or a failed
 * save shows in that picker's Create row; with the picker closed, nothing
 * changed, so there is nothing to say.
 */
function onCreated(picker: TagPicker | null, event: Extract<TagPickerEvent, { type: 'created' }>): TagPickerStep {
  const ours = picker !== null && picker.session === event.session && picker.creating
  const { result } = event
  if (result.type === 'applied') {
    const choose: TagPickerCommand = { type: 'choose', tagId: result.tag.id, announcement: chosenAnnouncement(result.tag.name) }
    return ours ? step(null, choose, 'primary') : step(picker, choose)
  }
  if (!ours) {
    return step(picker)
  }
  // Counted, so the same words after a retry are read out again (D-109).
  const problem = result.type === 'refused' ? result.message : TAG_WORDS.saveFailed
  return step({ ...picker, creating: false, createProblem: problem, problems: picker.problems + 1 })
}

/** The parts of a keydown in the picker that it reads. A KeyboardEvent fits. */
export interface PickerKeyPress {
  readonly key: string
  /** True while an input method is composing text: Enter and Esc belong to it then. */
  readonly isComposing: boolean
}

/**
 * What a key in the picker means (D-101, D-107): Up and Down move the
 * highlight, Enter picks, Esc closes, and Tab and Shift+Tab close too (the
 * picker has a single stop, so Tab doesn't stay inside it, unlike the other
 * popovers, D-78). Null for every other key, which the field takes. The
 * screen prevents the browser's own handling of the keys that mean something.
 */
export function tagPickerKey(press: PickerKeyPress): TagPickerEvent | null {
  if (press.isComposing) {
    return null
  }
  switch (press.key) {
    case 'ArrowDown':
      return { type: 'move', by: 1 }
    case 'ArrowUp':
      return { type: 'move', by: -1 }
    case 'Enter':
      return { type: 'enter' }
    case 'Escape':
      return { type: 'close', how: 'escape' }
    case 'Tab':
      return { type: 'close', how: 'tab' }
    default:
      return null
  }
}

/**
 * Runs a choice on the timer store (D-107). Returns why the timer logic
 * refused it (a break, or a tag no longer in use), or null once applied; an
 * applied choice is announced through the timer's status region, even one
 * that changed nothing (the tag already chosen: the store's announce speaks
 * the same words again), a refused one by the store with the reason, like any
 * refused step. A create is run by the screen through the session log, whose
 * result comes back as a 'created' event.
 */
export function runTagChoice(
  store: Pick<TimerStore, 'setTag' | 'announce'>,
  command: Extract<TagPickerCommand, { type: 'choose' }>,
): string | null {
  const refusal = store.setTag(command.tagId)
  if (refusal === null) {
    store.announce(command.announcement)
  }
  return refusal
}
