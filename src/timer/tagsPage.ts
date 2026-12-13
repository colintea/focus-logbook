/**
 * The Tags page (spec 6.6; D-102, D-103, D-105, D-106, D-109, D-110): what
 * it shows, what each press and key does, which change to make, what is read
 * out, and where keyboard focus goes.
 *
 * A pure reducer, like tagPicker.ts and presetScreen.ts, so these rules are
 * tested here and the page stays thin (D-69): each user event, and each
 * result the session log sends back, gives the page's next state, the change
 * to make, if any, and where focus goes. The page renders what tagsPageView
 * returns and runs each command with runTagsPageCommand. Every word it shows
 * is here or in tags.ts.
 *
 * The page offers only what the rules allow, checked against the tags of a
 * fresh read; the session log has the last word on every change, checked
 * inside the database (D-103). Nothing here checks or decides with the last
 * list read (D-106): that list is only drawn, read-only, while the tags can't
 * be read. Whether the current session has the tag being deleted comes from
 * the timer in the tab running it, and from the saved timer record, checked
 * as on load, in any other tab (D-102).
 */

import { trimName } from './names.ts'
import { TAG_PICKER_WORDS, type TagCreateResult } from './tagPicker.ts'
import { MAX_TAGS, orderTags, type Tag, TAG_WORDS, tagInUse, tagNameError } from './tags.ts'
import { sessionTag, type TimerState } from './timer.ts'

/** The words of the Tags page (spec 6.6, D-110). The messages are TAG_WORDS'. */
export const TAGS_PAGE_WORDS = {
  title: 'Tags',
  /** The New tag field's placeholder and accessible name. */
  newTag: 'New tag',
  add: 'Add',
  /** The pencil's tooltip; its accessible name is renameName's. */
  rename: 'Rename',
  /** The bin's tooltip, and the confirmation's Delete button; the bin's accessible name is deleteName's. */
  delete: 'Delete',
  save: 'Save',
  cancel: 'Cancel',
  keep: 'Keep',
  /** The list's accessible name, as in the mockup. */
  list: 'Tags',
  /** The one line with no tags yet (D-110). */
  empty: 'No tags yet. Add one here, or from the tag pill below the timer.',
  /** Above the last list read while the tags can't be read (D-106, D-110): the picker's words. */
  unreadable: TAG_PICKER_WORDS.unreadable,
  /** The delete confirmation's first sentence (D-102). */
  pastSessions: 'Past sessions will show no tag.',
  /** Added when a focus session with the tag is running or paused (D-102). */
  currentSession: 'The current session will be saved without a tag.',
} as const

/** The count under the title (D-110): "6 of 30 tags". */
export function tagCount(count: number): string {
  return `${count} of ${MAX_TAGS} tags`
}

/** The pencil's accessible name, which the rename field shares (D-110): "Rename AZ-104 study". */
export function renameName(name: string): string {
  return `Rename ${name}`
}

/** The bin's accessible name (D-110): "Delete AZ-104 study". */
export function deleteName(name: string): string {
  return `Delete ${name}`
}

/** The delete confirmation's question (D-102): "Delete AZ-104 study?". */
export function deleteQuestion(name: string): string {
  return `Delete ${name}?`
}

/** Read out after each change (D-110): "AZ-104 study added", "Renamed to AZ-104 Study", "AZ-104 study deleted". */
export function addedAnnouncement(name: string): string {
  return `${name} added`
}

export function renamedAnnouncement(name: string): string {
  return `Renamed to ${name}`
}

export function deletedAnnouncement(name: string): string {
  return `${name} deleted`
}

// --- What the page needs ---------------------------------------------------

/**
 * What this tab knows of the session in progress (D-102): in the tab running
 * the timer, the tag of its focus session running or paused (sessionTag),
 * null with none; any other tab reads the saved timer record instead.
 */
export type TimerSession = { readonly here: true; readonly tagId: string | null } | { readonly here: false }

/** The timer store's snapshot as the Tags page reads it: the timer runs here once it is loaded (D-81, D-88). */
export function timerSessionOf(timer: { readonly loaded: boolean; readonly state: Pick<TimerState, 'tagId' | 'timer'> }): TimerSession {
  return timer.loaded ? { here: true, tagId: sessionTag(timer.state) } : { here: false }
}

/** The session log's snapshot as the Tags page reads it. */
export interface TagsLog {
  /** The storage status ('opening', 'ready', …). */
  readonly status: string
  readonly tags: readonly Tag[] | null
  readonly lastReadTags: readonly Tag[] | null
  readonly tagsPending: boolean
}

/**
 * The page has nothing to show yet: the database is opening, or it has
 * opened and the first read of the tags is under way. Not to be mistaken for
 * tags that can't be read, which the page says (D-110).
 */
export function tagsPageLoading(log: Pick<TagsLog, 'status' | 'tags' | 'tagsPending'>): boolean {
  return log.tags === null && (log.status === 'opening' || (log.status === 'ready' && log.tagsPending))
}

export interface TagsPageContext {
  /** The tags in use, A–Z, from a fresh read (the session log's snapshot), or null while they can't be read (D-103). */
  readonly tags: readonly Tag[] | null
  /** The last list read, for display only (D-106): the read-only rows while `tags` is null. */
  readonly lastRead: readonly Tag[] | null
  /** Nothing to show yet (tagsPageLoading). */
  readonly loading: boolean
  readonly timer: TimerSession
}

/** The page's context from the two snapshots it reads. */
export function tagsPageContext(log: TagsLog, timer: TimerSession): TagsPageContext {
  return { tags: log.tags, lastRead: log.lastReadTags, loading: tagsPageLoading(log), timer }
}

// --- The page's state -------------------------------------------------------

/** What the page's polite status region reads out: the latest words, and how many announcements so far (D-109). */
export interface Spoken {
  readonly text: string
  readonly count: number
}

/** A row being renamed (D-102, D-110). */
export interface Renaming {
  readonly type: 'renaming'
  /** Which opening this is, so a result finds the edit it came from. */
  readonly edit: number
  readonly tagId: string
  /** The tag's name when the edit opened: where focus goes if another tab removes the row. */
  readonly name: string
  /** The field as typed. */
  readonly text: string
  /** Why the last save didn't happen, under the field until the next edit or try (D-105). */
  readonly problem: string | null
  /** The rename is being saved: the row waits for the result. */
  readonly saving: boolean
}

/** A row asking whether to delete its tag (D-102, D-110). */
export interface Confirming {
  readonly type: 'confirming'
  readonly edit: number
  readonly tagId: string
  readonly name: string
  /** Why the last delete didn't happen, in the row until the next try (D-105). */
  readonly problem: string | null
  readonly deleting: boolean
  /**
   * In a tab that doesn't run the timer, the saved timer record is being read
   * (D-102): the confirmation shows, and takes focus, only once it has been,
   * so its question is read out whole.
   */
  readonly reading: boolean
  /**
   * The session's tag when the confirmation opened: from the saved timer
   * record in another tab, from the timer here (kept in case this tab hands
   * the timer over while the confirmation is open).
   */
  readonly openedWith: string | null
}

export interface TagsPage {
  /** The New tag field as typed. */
  readonly newText: string
  /** Why the last add didn't happen, under the New tag field until the next edit or try (D-105). */
  readonly newProblem: string | null
  /** The name an add under way was asked for, or null: a second Add waits for its result. */
  readonly adding: string | null
  /** The one row renaming or asking to delete (D-110), or null. */
  readonly row: Renaming | Confirming | null
  /** How many row edits have opened: numbers the next one. */
  readonly edits: number
  readonly spoken: Spoken
}

/** The page as it opens: an empty field, no row edited, nothing said. */
export const TAGS_PAGE_AT_REST: TagsPage = {
  newText: '',
  newProblem: null,
  adding: null,
  row: null,
  edits: 0,
  spoken: { text: '', count: 0 },
}

/**
 * The page as it stands with these tags (D-103, D-106, D-110): while the
 * tags can't be read, no row is edited; and an edit whose tag is no longer in
 * use (deleted in another tab) closes with no change, unless its own save is
 * under way, whose result closes it.
 */
export function currentTagsPage(page: TagsPage, context: Pick<TagsPageContext, 'tags'>): TagsPage {
  const { row } = page
  if (row === null) {
    return page
  }
  if (context.tags === null) {
    return { ...page, row: null }
  }
  const underWay = row.type === 'renaming' ? row.saving : row.deleting
  return underWay || tagInUse(context.tags, row.tagId) !== undefined ? page : { ...page, row: null }
}

// --- What the page shows ----------------------------------------------------

/** The New tag field (D-102, D-110). */
export interface NewTagView {
  readonly text: string
  /**
   * At 30 tags the field and Add are greyed out, still focusable, with the
   * limit as their tooltip and under the field before anyone types (D-102).
   */
  readonly greyed: boolean
  /** Under the field: the limit at 30 tags, otherwise why the last add didn't happen; null for none. */
  readonly message: string | null
}

export type TagsPageRow =
  /** The name with its pencil and bin (D-110); no buttons in the read-only view. */
  | {
      readonly kind: 'plain'
      readonly tagId: string
      readonly name: string
      readonly renameName: string
      readonly deleteName: string
      readonly actions: boolean
    }
  /** A field with Save and Cancel (D-102). */
  | {
      readonly kind: 'renaming'
      readonly tagId: string
      readonly name: string
      /** The field's accessible name: the pencil's (renameName). */
      readonly fieldName: string
      readonly text: string
      readonly message: string | null
    }
  /** The question, its sentences, Keep and Delete (D-102). */
  | {
      readonly kind: 'confirming'
      readonly tagId: string
      readonly name: string
      readonly question: string
      readonly sentences: readonly string[]
      readonly message: string | null
    }

export interface TagsPageView {
  /** Nothing to show yet but the title (tagsPageLoading). */
  readonly loading: boolean
  /** The tags can't be read: the message above the last list read, read-only (D-106, D-110). */
  readonly readOnly: boolean
  /** "6 of 30 tags", or null when no list was ever read. */
  readonly count: string | null
  /** The New tag field, or null when the page has none (loading, read-only). */
  readonly newTag: NewTagView | null
  /** No tags yet, and the tags could be read: the one line about tags. */
  readonly empty: boolean
  /** The tags A–Z, as rows. */
  readonly rows: readonly TagsPageRow[]
  readonly spoken: Spoken
}

function plainRow(tag: Tag, actions: boolean): TagsPageRow {
  return { kind: 'plain', tagId: tag.id, name: tag.name, renameName: renameName(tag.name), deleteName: deleteName(tag.name), actions }
}

/**
 * Does the current session have this tag (D-102)? In the tab running the
 * timer, from its timer; in any other tab, from the saved timer record read
 * when the confirmation opened. Never from the last list read.
 */
function sessionHasTag(row: Confirming, timer: TimerSession): boolean {
  return (timer.here ? timer.tagId : row.openedWith) === row.tagId
}

function rowOf(tag: Tag, row: TagsPage['row'], timer: TimerSession): TagsPageRow {
  if (row?.tagId !== tag.id) {
    return plainRow(tag, true)
  }
  if (row.type === 'renaming') {
    return { kind: 'renaming', tagId: tag.id, name: tag.name, fieldName: renameName(tag.name), text: row.text, message: row.problem }
  }
  if (row.reading) {
    return plainRow(tag, true)
  }
  const sentences = sessionHasTag(row, timer) ? [TAGS_PAGE_WORDS.pastSessions, TAGS_PAGE_WORDS.currentSession] : [TAGS_PAGE_WORDS.pastSessions]
  return { kind: 'confirming', tagId: tag.id, name: tag.name, question: deleteQuestion(tag.name), sentences, message: row.problem }
}

/** What the page shows for the tags and the timer as they are now. */
export function tagsPageView(stored: TagsPage, context: TagsPageContext): TagsPageView {
  const page = currentTagsPage(stored, context)
  const { tags, lastRead } = context
  if (context.loading) {
    return { loading: true, readOnly: false, count: null, newTag: null, empty: false, rows: [], spoken: page.spoken }
  }
  if (tags === null) {
    // The last list read, drawn only: no field and no buttons (D-106, D-110).
    return {
      loading: false,
      readOnly: true,
      count: lastRead === null ? null : tagCount(lastRead.length),
      newTag: null,
      empty: false,
      rows: (lastRead ?? []).map((tag) => plainRow(tag, false)),
      spoken: page.spoken,
    }
  }
  const atLimit = tags.length >= MAX_TAGS
  return {
    loading: false,
    readOnly: false,
    count: tagCount(tags.length),
    newTag: { text: page.newText, greyed: atLimit, message: atLimit ? TAG_WORDS.tooMany : page.newProblem },
    empty: tags.length === 0,
    rows: tags.map((tag) => rowOf(tag, page.row, context.timer)),
    spoken: page.spoken,
  }
}

// --- Events, commands and focus ---------------------------------------------

/** What became of a change, as the session log reports it (its TagChangeResult). */
export type TagChangeOutcome = TagCreateResult

export type TagsPageEvent =
  | { readonly type: 'new_text'; readonly text: string }
  /** Add, or Enter in the New tag field. */
  | { readonly type: 'add' }
  /** A row's pencil. */
  | { readonly type: 'rename'; readonly tagId: string }
  | { readonly type: 'rename_text'; readonly text: string }
  /** Save, or Enter in the rename field. */
  | { readonly type: 'save' }
  | { readonly type: 'cancel' }
  /** A row's bin. */
  | { readonly type: 'ask_delete'; readonly tagId: string }
  | { readonly type: 'keep' }
  /** Delete, in the confirmation. */
  | { readonly type: 'confirm_delete' }
  /** Esc in the edited row: Cancel while renaming, Keep while confirming. */
  | { readonly type: 'escape' }
  /** The session log's snapshot changed: a change here or in another tab, or the tags stopped being readable. */
  | { readonly type: 'tags_changed' }
  /** A command has settled. */
  | { readonly type: 'added'; readonly name: string; readonly result: TagChangeOutcome }
  | { readonly type: 'renamed'; readonly edit: number; readonly result: TagChangeOutcome }
  | { readonly type: 'deleted'; readonly edit: number; readonly result: TagChangeOutcome }
  | { readonly type: 'session_read'; readonly edit: number; readonly tagId: string | null }

export type TagsPageCommand =
  /** Add a tag with this name (the session log checks it inside the database, D-103). */
  | { readonly type: 'add'; readonly name: string }
  | { readonly type: 'rename'; readonly edit: number; readonly tagId: string; readonly name: string }
  | { readonly type: 'delete'; readonly edit: number; readonly tagId: string }
  /** Read the saved timer record's session tag, for a confirmation in a tab that doesn't run the timer (D-102). */
  | { readonly type: 'read_session'; readonly edit: number }

/**
 * Where keyboard focus goes (spec 6.6): the New tag field after Add; the
 * rename field when renaming opens or a save didn't happen; Keep when the
 * confirmation opens; the row's pencil after Save or Cancel, its bin after
 * Keep or Esc; after a confirmed Delete, the next row's pencil, else the
 * previous row's, else the New tag field.
 */
export type TagsPageFocus =
  | { readonly to: 'new_field' }
  | { readonly to: 'rename_field' }
  | { readonly to: 'keep' }
  | { readonly to: 'pencil' | 'bin'; readonly tagId: string }

export interface TagsPageStep {
  readonly page: TagsPage
  readonly command: TagsPageCommand | null
  readonly focus: TagsPageFocus | null
  /**
   * Move focus only if it was inside this tag's row (a tag ID), or always
   * (null). Set when another tab removed the row being edited: focus that was
   * in it would be lost with it, and focus anywhere else is left alone.
   */
  readonly onlyIfFocusIn: string | null
}

const NEW_FIELD: TagsPageFocus = { to: 'new_field' }
const RENAME_FIELD: TagsPageFocus = { to: 'rename_field' }
const KEEP: TagsPageFocus = { to: 'keep' }

function step(
  page: TagsPage,
  command: TagsPageCommand | null = null,
  focus: TagsPageFocus | null = null,
  onlyIfFocusIn: string | null = null,
): TagsPageStep {
  return { page, command, focus, onlyIfFocusIn }
}

/** The page with `text` read out next: a new count, so the same words as last time are read out again (D-109). */
function say(page: TagsPage, text: string): TagsPage {
  return { ...page, spoken: { text, count: page.spoken.count + 1 } }
}

/**
 * Where focus goes once a tag's row has gone (spec 6.6): the next row's
 * pencil, else the previous row's, else the New tag field. `tags` are the
 * tags in use now; the row's place among them comes from the A–Z order.
 */
export function focusAfterRemoval(tags: readonly Tag[], removed: Pick<Tag, 'id' | 'name'>): TagsPageFocus {
  const others = tags.filter((tag) => tag.id !== removed.id)
  const ordered = orderTags([...others, { id: removed.id, name: removed.name, deleted: false, updatedAt: '' }])
  const index = ordered.findIndex((tag) => tag.id === removed.id)
  const neighbour = ordered.at(index + 1) ?? (index > 0 ? ordered.at(index - 1) : undefined)
  return neighbour === undefined ? NEW_FIELD : { to: 'pencil', tagId: neighbour.id }
}

/** An edit whose tag another tab removed closes with no change, focus going on if it was in the row. */
function closedAsRemoved(page: TagsPage, row: Renaming | Confirming, tags: readonly Tag[]): TagsPageStep {
  return step({ ...page, row: null }, null, focusAfterRemoval(tags, { id: row.tagId, name: row.name }), row.tagId)
}

/**
 * The page's next state after an event, the change to make and where focus
 * goes (spec 6.6; D-102, D-105, D-109, D-110).
 */
export function tagsPageStep(previous: TagsPage, event: TagsPageEvent, context: TagsPageContext): TagsPageStep {
  const page = currentTagsPage(previous, context)
  const { tags } = context

  switch (event.type) {
    case 'tags_changed': {
      // A change from another tab that removed the row being edited closes that edit with no change.
      const removed = previous.row !== null && page.row === null && tags !== null ? previous.row : null
      return removed === null || tags === null ? step(page) : closedAsRemoved(page, removed, tags)
    }
    case 'added':
      return onAdded(page, event)
    case 'renamed':
      return onRenamed(page, event, tags)
    case 'deleted':
      return onDeleted(page, event, tags)
    case 'session_read': {
      const { row } = page
      if (row?.type !== 'confirming' || row.edit !== event.edit || !row.reading) {
        return step(page)
      }
      return step({ ...page, row: { ...row, reading: false, openedWith: event.tagId } }, null, KEEP)
    }
  }

  // Nothing changes while the tags can't be read: the read-only view has no field and no buttons (D-106, D-110).
  if (tags === null || context.loading) {
    return step(page)
  }
  const { row } = page
  switch (event.type) {
    case 'new_text':
      // The message goes away at the next edit (D-105).
      return step({ ...page, newText: event.text, newProblem: null })
    case 'add': {
      // Greyed out at 30 (D-102): Add does nothing, the limit already shows.
      if (page.adding !== null || tags.length >= MAX_TAGS) {
        return step(page)
      }
      const error = tagNameError(page.newText, tags, null)
      if (error !== null) {
        return step(say({ ...page, newProblem: error }, error), null, NEW_FIELD)
      }
      return step({ ...page, adding: page.newText, newProblem: null }, { type: 'add', name: page.newText })
    }
    case 'rename': {
      // One row at a time (D-110): opening another closes the one open, with no change.
      const tag = tagInUse(tags, event.tagId)
      if (tag === undefined) {
        return step(page)
      }
      const edit = page.edits + 1
      const renaming: Renaming = { type: 'renaming', edit, tagId: tag.id, name: tag.name, text: tag.name, problem: null, saving: false }
      return step({ ...page, edits: edit, row: renaming }, null, RENAME_FIELD)
    }
    case 'rename_text':
      if (row?.type !== 'renaming' || row.saving) {
        return step(page)
      }
      return step({ ...page, row: { ...row, text: event.text, problem: null } })
    case 'save': {
      if (row?.type !== 'renaming' || row.saving) {
        return step(page)
      }
      const tag = tagInUse(tags, row.tagId)
      if (tag !== undefined && trimName(row.text) === tag.name) {
        // Nothing to change: as Cancel.
        return step({ ...page, row: null }, null, { to: 'pencil', tagId: row.tagId })
      }
      // Another letter case of its own name is allowed: the check compares only with the other tags (D-110).
      const error = tagNameError(row.text, tags, row.tagId)
      if (error !== null) {
        return step(say({ ...page, row: { ...row, problem: error } }, error), null, RENAME_FIELD)
      }
      return step({ ...page, row: { ...row, saving: true, problem: null } }, { type: 'rename', edit: row.edit, tagId: row.tagId, name: row.text })
    }
    case 'cancel':
      return row?.type === 'renaming' ? cancelRename(page, row) : step(page)
    case 'ask_delete': {
      const tag = tagInUse(tags, event.tagId)
      if (tag === undefined) {
        return step(page)
      }
      const edit = page.edits + 1
      const { timer } = context
      const confirming: Confirming = {
        type: 'confirming',
        edit,
        tagId: tag.id,
        name: tag.name,
        problem: null,
        deleting: false,
        // Another tab reads the saved timer record first (D-102); the tab running the timer knows already.
        reading: !timer.here,
        openedWith: timer.here ? timer.tagId : null,
      }
      const opened = { ...page, edits: edit, row: confirming }
      return timer.here ? step(opened, null, KEEP) : step(opened, { type: 'read_session', edit })
    }
    case 'keep':
      return row?.type === 'confirming' ? keepTag(page, row) : step(page)
    case 'confirm_delete':
      if (row?.type !== 'confirming' || row.deleting || row.reading) {
        return step(page)
      }
      return step({ ...page, row: { ...row, deleting: true, problem: null } }, { type: 'delete', edit: row.edit, tagId: row.tagId })
    case 'escape':
      if (row?.type === 'renaming') {
        return cancelRename(page, row)
      }
      return row?.type === 'confirming' ? keepTag(page, row) : step(page)
  }
}

/** Cancel, or Esc while renaming: no change, focus back on the row's pencil. Waits while the save is under way. */
function cancelRename(page: TagsPage, row: Renaming): TagsPageStep {
  return row.saving ? step(page) : step({ ...page, row: null }, null, { to: 'pencil', tagId: row.tagId })
}

/** Keep, or Esc while confirming: no change, focus back on the row's bin (D-110). Waits while the delete is under way. */
function keepTag(page: TagsPage, row: Confirming): TagsPageStep {
  return row.deleting ? step(page) : step({ ...page, row: null }, null, { to: 'bin', tagId: row.tagId })
}

/**
 * An add has settled: the tag is read out and the field empties for the next
 * one (unless something else was typed meanwhile); or why it didn't happen
 * shows under the field, what was typed stays, and it is read out, again if
 * it repeats (D-105, D-109). Focus stays in the field either way.
 */
function onAdded(page: TagsPage, event: Extract<TagsPageEvent, { type: 'added' }>): TagsPageStep {
  const settled = { ...page, adding: null }
  const { result } = event
  if (result.type === 'applied') {
    const newText = page.newText === event.name ? '' : page.newText
    return step(say({ ...settled, newText }, addedAnnouncement(result.tag.name)), null, NEW_FIELD)
  }
  const problem = result.type === 'refused' ? result.message : TAG_WORDS.saveFailed
  return step(say({ ...settled, newProblem: problem }, problem), null, NEW_FIELD)
}

/**
 * A rename has settled. Saved: read out, and its edit closes with focus on
 * the pencil. Not saved: why shows under the field, read out (D-105, D-109),
 * focus in the field; unless another tab deleted the tag meanwhile, which
 * closes the edit with no change.
 */
function onRenamed(page: TagsPage, event: Extract<TagsPageEvent, { type: 'renamed' }>, tags: readonly Tag[] | null): TagsPageStep {
  const { row } = page
  const ours = row?.type === 'renaming' && row.edit === event.edit ? row : null
  const { result } = event
  if (result.type === 'applied') {
    const spoken = say(page, renamedAnnouncement(result.tag.name))
    return ours === null ? step(spoken) : step({ ...spoken, row: null }, null, { to: 'pencil', tagId: ours.tagId })
  }
  if (ours === null || tags === null) {
    return step(page)
  }
  if (tagInUse(tags, ours.tagId) === undefined) {
    return closedAsRemoved(page, ours, tags)
  }
  const problem = result.type === 'refused' ? result.message : TAG_WORDS.saveFailed
  return step(say({ ...page, row: { ...ours, saving: false, problem } }, problem), null, RENAME_FIELD)
}

/**
 * A delete has settled. Saved: read out, and focus moves to the next row's
 * pencil, else the previous row's, else the New tag field. Not saved: why
 * shows in the row, read out (D-105, D-109), and focus stays on Delete;
 * unless another tab deleted the tag meanwhile, which closes the edit.
 */
function onDeleted(page: TagsPage, event: Extract<TagsPageEvent, { type: 'deleted' }>, tags: readonly Tag[] | null): TagsPageStep {
  const { row } = page
  const ours = row?.type === 'confirming' && row.edit === event.edit ? row : null
  const { result } = event
  if (result.type === 'applied') {
    const spoken = say(page, deletedAnnouncement(result.tag.name))
    if (ours === null) {
      return step(spoken)
    }
    const closed = { ...spoken, row: null }
    return tags === null ? step(closed) : step(closed, null, focusAfterRemoval(tags, result.tag))
  }
  if (ours === null || tags === null) {
    return step(page)
  }
  if (tagInUse(tags, ours.tagId) === undefined) {
    return closedAsRemoved(page, ours, tags)
  }
  const problem = result.type === 'refused' ? result.message : TAG_WORDS.saveFailed
  return step(say({ ...page, row: { ...ours, deleting: false, problem } }, problem))
}

// --- Running the commands -------------------------------------------------

/** The session log's tag changes and its record read, as the page uses them. */
export interface TagsPageActions {
  readonly addTag: (name: string) => Promise<TagChangeOutcome>
  readonly renameTag: (tagId: string, name: string) => Promise<TagChangeOutcome>
  readonly deleteTag: (tagId: string) => Promise<TagChangeOutcome>
  readonly readSessionTag: () => Promise<string | null>
}

/** Runs a command through the session log; its result comes back as an event to `dispatch`. */
export function runTagsPageCommand(actions: TagsPageActions, command: TagsPageCommand, dispatch: (event: TagsPageEvent) => void): void {
  switch (command.type) {
    case 'add':
      void actions.addTag(command.name).then((result) => dispatch({ type: 'added', name: command.name, result }))
      return
    case 'rename':
      void actions.renameTag(command.tagId, command.name).then((result) => dispatch({ type: 'renamed', edit: command.edit, result }))
      return
    case 'delete':
      void actions.deleteTag(command.tagId).then((result) => dispatch({ type: 'deleted', edit: command.edit, result }))
      return
    case 'read_session':
      void actions.readSessionTag().then((tagId) => dispatch({ type: 'session_read', edit: command.edit, tagId }))
      return
  }
}
