/**
 * A tag and the tag list it opens, on the card and in a finished session's
 * open row (spec 6.2; handoff 4.7; D-101, D-107, D-186): what the tag says,
 * which rows the list has, where the highlight is, what each key does, and
 * where keyboard focus goes.
 *
 * A pure reducer, like timerScreen.ts and presetPanel.ts, so these rules are
 * tested here and the screen stays thin (D-69): each user event gives the
 * list's next state, the change to make, if any, and where focus goes. The
 * screen renders what tagPickerView returns, gives the tag to the timer
 * (runTagChoice) or to the session (rowEdits.ts), and adds one through
 * tagEdits.ts, which also says why it couldn't. Every word shown is here or in
 * tags.ts.
 *
 * The list only offers what the rules allow; the timer logic has the last word
 * on a choice for the card (setTag refuses a break, or a tag no longer in use),
 * and the session log on a new tag (checked inside the database, D-103).
 */

import { trimName } from './names.ts'
import { highlightIn, itemsFound, movedHighlight, type PickerListEvent } from './pickerList.ts'
import { MAX_TAGS, type Tag, TAG_WORDS, tagInUse } from './tags.ts'
import type { TimerView } from './timer.ts'
import type { TimerStore } from './timerStore.ts'
import { takeTagName } from './typedText.ts'
import type { TimerMode } from './validation.ts'

/** The words of the pill and the picker (D-101, D-106 to D-108, D-186). The limit's are TAG_WORDS'. */
export const TAG_PICKER_WORDS = {
  /** The accessible name of the pill with no tag chosen, which is only the symbol, and its tooltip (D-194). */
  addTag: 'Add a tag',
  /** A chosen tag whose name was never read (D-106). */
  unknownTag: 'Tag',
  /** The picker's accessible name. */
  dialog: 'Tag',
  /** The field's placeholder and accessible name. */
  field: 'Find or add a tag',
  /** The rows' accessible name. */
  list: 'Tags',
  noTag: 'No tag',
  /** Read after the current choice's name, which the eye gets from the check: "AZ-104 study, current". */
  current: 'current',
  /** All the picker shows while the tags can't be read (D-106, D-176). */
  unreadable: "Tags can't be changed right now.",
} as const

/** The chosen pill's accessible name (D-101): "Tag: AZ-104 study. Change tag". */
export function pillName(name: string): string {
  return `Tag: ${name}. Change tag`
}

/** The row that adds a tag (handoff 4.7): Add "Spanish", with the name as it will be kept (the spaces at its ends removed). */
export function createLabel(name: string): string {
  return `Add "${trimName(name)}"`
}

/** The current choice's accessible name in the list: "AZ-104 study, current" (the eye gets it from the check). */
export function currentRowName(label: string): string {
  return `${label}, ${TAG_PICKER_WORDS.current}`
}

/** What screen readers hear after a pick, a tag just added included (D-107): "AZ-104 study chosen", or "No tag chosen". */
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

/** What the pill on the card shows (D-101). */
export interface TagPillView {
  /** A tag is chosen: the accent's pill, with its name. Otherwise only the symbol shows (D-194). */
  readonly chosen: boolean
  /** "AZ-104 study" or "Tag"; without a tag "Add a tag", which only its tooltip shows. */
  readonly text: string
  /**
   * Its accessible name, which always contains `text` (WCAG 2.5.3, Label in
   * Name; D-108): "Tag: AZ-104 study. Change tag", or "Add a tag".
   */
  readonly name: string
}

/** The pill for the chosen tag's name (chosenTagName), or null for no tag. */
export function tagPill(name: string | null): TagPillView {
  return name === null
    ? { chosen: false, text: TAG_PICKER_WORDS.addTag, name: TAG_PICKER_WORDS.addTag }
    : { chosen: true, text: name, name: pillName(name) }
}

/** The tooltip of the pill on the card while it is only the symbol: with its key, unless the shortcuts are off (D-194). In a row it never has the key: T opens the card's list. */
export function emptyTagTooltip(shortcutsOn: boolean): string {
  return shortcutsOn ? `${TAG_PICKER_WORDS.addTag} (T)` : TAG_PICKER_WORDS.addTag
}

// --- The picker ------------------------------------------------------------

/** The "No tag" row's key. A tag row's key is its ID. */
export const NO_TAG_KEY = 'none'
/** The key of the row that adds a tag. */
export const CREATE_KEY = 'create'

/** The picker while it is open. */
export interface TagPicker {
  /** Which opening this is, numbered by the screen, so an added tag finds the picker it came from. */
  readonly session: number
  /**
   * The tags can be read, so it has its field and list; it closes if they stop
   * being readable (D-101: the tab went out of date). False: it opened with
   * only the D-106 message, which makes way for them once they can.
   */
  readonly readable: boolean
  /** The field as typed, 24 characters at most (D-186). */
  readonly text: string
  /** The highlighted row's key, or null for none: until you type or press an arrow key (D-186). */
  readonly highlight: string | null
  /** A tag is being added: keys and presses wait for its result. */
  readonly creating: boolean
}

/** What the picker needs from the timer or the finished session, and from the session log. */
export interface TagPickerContext {
  /** The tags in use, A–Z (the session log's snapshot), or null while they can't be read (D-103). */
  readonly tags: readonly Tag[] | null
  /** The sidebar tucks this tag away (useSidebarTags.ts), so it shows only when you type (D-154). Left out: none is. */
  readonly isTucked?: (tagId: string) => boolean
  /** The ID of the tag on the card, or the session's, or null for no tag. One that isn't in use any more counts as none. */
  readonly chosen: string | null
  /** The timer's mode, for the card: its picker works during focus only (D-101). Null in a finished session, where it works whatever the timer does (D-186). */
  readonly mode: TimerMode | null
}

export type TagPickerRowKind = 'none' | 'tag' | 'create'

export interface TagPickerRow {
  /** NO_TAG_KEY, the tag's ID, or CREATE_KEY. */
  readonly key: string
  readonly kind: TagPickerRowKind
  /** "No tag", the tag's name, or Add "…". */
  readonly label: string
  /** The tag a press chooses: null for "No tag" (and for the row that adds one). */
  readonly tagId: string | null
  /** The current choice: it shows the check. */
  readonly current: boolean
  /** The keyboard's row (aria-activedescendant). */
  readonly highlighted: boolean
}

/** What the picker shows. */
export interface TagPickerView {
  /** The tags can't be read: only the D-106 message, no field and no list. */
  readonly unreadable: boolean
  readonly text: string
  readonly rows: readonly TagPickerRow[]
  /** The highlighted row's key, or null for none. */
  readonly highlight: string | null
  /** The line in place of the rows, which is read out: with 30 tags nothing can be added, and none matches (D-186). Empty otherwise. */
  readonly status: string
}

/** Is there text in the field? Only spaces count as nothing. */
const isTyping = ({ text }: Pick<TagPicker, 'text'>): boolean => trimName(text) !== ''

/** The current choice's key, or null without one. */
function currentKey({ tags, chosen }: TagPickerContext): string | null {
  return tagInUse(tags ?? [], chosen)?.id ?? null
}

type Row = Omit<TagPickerRow, 'highlighted'>

/**
 * The rows, before the highlight (D-101, D-186). With nothing typed: the tags
 * A–Z that aren't tucked away, the current one in any case, then "No tag" if
 * there is a tag to take off. While typing: the tags whose name starts with the
 * text, then the others that contain it, both A–Z and ignoring case (names.ts,
 * D-191), then the row that adds one, unless a tag has exactly that name or
 * there are 30. None while the tags can't be read (D-106).
 */
function rowsOf({ text }: Pick<TagPicker, 'text'>, context: TagPickerContext): readonly Row[] {
  const { tags, isTucked } = context
  if (tags === null) {
    return []
  }
  const current = currentKey(context)
  const tagRow = ({ id, name }: Tag): Row => ({ key: id, kind: 'tag', label: name, tagId: id, current: id === current })
  if (!isTyping({ text })) {
    const inView = tags.filter(({ id }) => id === current || isTucked?.(id) !== true).map(tagRow)
    return current === null ? inView : [...inView, { key: NO_TAG_KEY, kind: 'none', label: TAG_PICKER_WORDS.noTag, tagId: null, current: false }]
  }
  const { found, isNamed } = itemsFound(tags, text)
  const canAdd = !isNamed && tags.length < MAX_TAGS
  return [...found.map(tagRow), ...(canAdd ? [{ key: CREATE_KEY, kind: 'create', label: createLabel(text), tagId: null, current: false } as const] : [])]
}

/** What the open picker shows for the tags as they are now. */
export function tagPickerView(picker: TagPicker, context: TagPickerContext): TagPickerView {
  const rows = rowsOf(picker, context)
  const highlight = highlightIn(rows, picker.highlight, isTyping(picker))
  return {
    unreadable: context.tags === null,
    text: picker.text,
    rows: rows.map((row) => ({ ...row, highlighted: row.key === highlight })),
    highlight,
    // Something typed always finds a tag or can be added, but for the limit.
    status: context.tags !== null && isTyping(picker) && rows.length === 0 ? TAG_WORDS.tooMany : '',
  }
}

/** How many rows it can have at most, whatever you type: every tag, and the one that adds another or "No tag". */
export function mostRows({ tags }: Pick<TagPickerContext, 'tags'>): number {
  return (tags?.length ?? 0) + 1
}

/**
 * The picker as it stands now (D-101, D-106, D-107): the one on the card
 * closed during a break, and any closed if it opened with the list and the
 * tags can no longer be read (the tab went out of date); otherwise open, its
 * highlight moved to the first row if its row has gone (another tab changed
 * the tags).
 */
export function currentTagPicker(picker: TagPicker | null, context: TagPickerContext): TagPicker | null {
  const { tags, mode } = context
  if (picker === null || (mode !== null && mode !== 'focus') || (picker.readable && tags === null)) {
    return null
  }
  if (tags === null) {
    return picker
  }
  const highlight = highlightIn(rowsOf(picker, context), picker.highlight, isTyping(picker))
  return highlight === picker.highlight && picker.readable ? picker : { ...picker, readable: true, highlight }
}

/**
 * The card's picker after the timer changed by itself (D-107): it closes with
 * no change when a run ends (a session reaching zero or auto-ending) or a
 * break comes. Where focus goes then is timerScreen.ts's focusOnTimerChange.
 * The one in a finished session doesn't care (D-186).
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

/** What became of the tag that was asked for: there it is, new or not, or it couldn't be added, and the message at the bottom says why (tagEdits.ts). */
export type TagCreateResult = { readonly type: 'applied'; readonly tag: Pick<Tag, 'id' | 'name'> } | { readonly type: 'failed' }

export type TagPickerEvent =
  /** A press on the pill, or T. `session` numbers this opening. */
  | { readonly type: 'open'; readonly session: number }
  /** The field and the list: typing, Up and Down, Enter, a press on a row, Esc, Tab and a press outside (pickerList.ts). */
  | PickerListEvent
  /** The tag this picker asked for has been added, or couldn't be. */
  | { readonly type: 'created'; readonly session: number; readonly result: TagCreateResult }

export type TagPickerCommand =
  /** Choose the tag, or no tag (null), with what screen readers hear once it is applied (D-107). */
  | { readonly type: 'choose'; readonly tagId: string | null; readonly announcement: string }
  /** Add a tag with this name (the session log checks it inside the database, D-103); `session` is the picker's. */
  | { readonly type: 'create'; readonly name: string; readonly session: number }

/**
 * Where keyboard focus goes (D-101, D-107, D-186): the field when the picker
 * opens (the picker itself when it shows only the D-106 message), the pill
 * after Esc, Tab or Shift+Tab, and after a pick (focusAfterPick). After a press
 * outside it stays where the press put it.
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

/** Where a pick puts focus: on the card on Start/Pause, so the next Space starts or pauses (D-101), and in a finished session back on its tag (D-186). */
export function focusAfterPick({ mode }: Pick<TagPickerContext, 'mode'>): 'pill' | 'primary' {
  return mode === null ? 'pill' : 'primary'
}

/** A press, or Enter, on a row. */
function onRow(picker: TagPicker, row: TagPickerRow, context: TagPickerContext): TagPickerStep {
  if (row.kind === 'create') {
    return step({ ...picker, highlight: row.key, creating: true }, { type: 'create', name: trimName(picker.text), session: picker.session })
  }
  // Applies at once (D-09).
  const announcement = chosenAnnouncement(row.kind === 'tag' ? row.label : null)
  return step(null, { type: 'choose', tagId: row.tagId, announcement }, focusAfterPick(context))
}

/**
 * The picker's next state after a user event, the change to make and where
 * focus goes (D-101, D-107, D-186).
 */
export function tagPickerStep(previous: TagPicker | null, event: TagPickerEvent, context: TagPickerContext): TagPickerStep {
  const picker = currentTagPicker(previous, context)

  if (event.type === 'created') {
    return onCreated(picker, event, context)
  }
  if (event.type === 'open') {
    // On the card during focus only, ready, running or paused (D-101); a press on the pill while it is open closes it as a press outside.
    if (picker !== null || (context.mode !== null && context.mode !== 'focus')) {
      return step(picker)
    }
    const readable = context.tags !== null
    return step({ session: event.session, readable, text: '', highlight: null, creating: false }, null, readable ? 'field' : 'picker')
  }
  if (picker === null) {
    return step(null)
  }
  if (event.type === 'close') {
    // No change (D-107). Esc, Tab and Shift+Tab put focus back on the pill; a press outside leaves it where it went.
    return step(null, null, event.how === 'outside' ? null : 'pill')
  }
  // Nothing to edit or pick while the tags can't be read (D-106), or while one is being added.
  const view = tagPickerView(picker, context)
  if (view.unreadable || picker.creating) {
    return step(picker)
  }
  switch (event.type) {
    case 'text': {
      // Typing puts the highlight on the first row, and emptying the field takes it away (D-186).
      const edited: TagPicker = { ...picker, text: takeTagName(picker.text, event.text).text, highlight: null }
      return step(currentTagPicker(edited, context))
    }
    case 'move':
      return step({ ...picker, highlight: movedHighlight(view.rows, view.highlight, currentKey(context), event.by) })
    case 'enter': {
      const row = view.rows.find((item) => item.highlighted)
      if (row !== undefined) {
        return onRow(picker, row, context)
      }
      // With nothing typed and no arrow key pressed it only closes (D-186). At the limit it does nothing.
      return isTyping(picker) ? step(picker) : step(null, null, focusAfterPick(context))
    }
    case 'pick': {
      const row = view.rows.find((item) => item.key === event.key)
      return row === undefined ? step(picker) : onRow(picker, row, context)
    }
  }
}

/**
 * The tag that was asked for has been added (D-107), and is then chosen,
 * wherever the picker is by now: on the card the timer logic refuses it if the
 * timer has moved to a break in between, and the tag stays added. If the picker
 * it came from is still open, it closes and focus goes where a pick puts it. If
 * the tag couldn't be added, that picker stays with what you typed, and Enter
 * tries again (D-186).
 */
function onCreated(picker: TagPicker | null, { session, result }: Extract<TagPickerEvent, { type: 'created' }>, context: TagPickerContext): TagPickerStep {
  const ours = picker !== null && picker.session === session && picker.creating
  if (result.type === 'applied') {
    const choose: TagPickerCommand = { type: 'choose', tagId: result.tag.id, announcement: chosenAnnouncement(result.tag.name) }
    return ours ? step(null, choose, focusAfterPick(context)) : step(picker, choose)
  }
  return step(ours ? { ...picker, creating: false } : picker)
}

/** The parts of a keydown in the picker that it reads. A KeyboardEvent fits. */
export interface PickerKeyPress {
  readonly key: string
  /** True while an input method is composing text: Enter and Esc belong to it then. */
  readonly isComposing: boolean
  /** True for the presses a held key repeats. */
  readonly repeat?: boolean
}

/**
 * What a key in the picker means (D-101, D-107): Up and Down move the
 * highlight, Enter picks, Esc closes, and Tab and Shift+Tab close too (the
 * picker has a single stop, so Tab doesn't stay inside it, unlike the other
 * popovers, D-78). Null for every other key, which the field takes, and for an
 * Enter still held down from opening the picker. The screen prevents the
 * browser's own handling of the keys that mean something.
 */
export function tagPickerKey(press: PickerKeyPress): PickerListEvent | null {
  if (press.isComposing) {
    return null
  }
  switch (press.key) {
    case 'ArrowDown':
      return { type: 'move', by: 1 }
    case 'ArrowUp':
      return { type: 'move', by: -1 }
    case 'Enter':
      return press.repeat === true ? null : { type: 'enter' }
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
 * refused step.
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
