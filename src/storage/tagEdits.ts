/**
 * What you do with tags in the sidebar, on a tag's page and in the tag list
 * (spec 3.6, 3.8, 6.2, 6.6; handoff 4.7; D-154, D-186): add one, give one
 * another name, delete one and bring it back.
 *
 * Plain TypeScript with a subscribe/getSnapshot pair, over the session log,
 * which runs each change's rule in one transaction (changeTag). It belongs to
 * the app and not to a page, like rowEdits.ts, so a deleted tag can be brought
 * back from any of them. What has to be said goes in `news`, which the message
 * at the bottom follows.
 *
 * Tags' names are never logged.
 */

import { sameName, trimName } from '../timer/names.ts'
import type { TagCreateResult } from '../timer/tagPicker.ts'
import { type Tag, TAG_WORDS, tagInUse } from '../timer/tags.ts'
import type { SessionLog } from './sessionLog.ts'

/** What the message at the bottom says about a tag. */
export interface TagNews {
  /** One more with each, so the shell shows each once. */
  readonly count: number
  /**
   * It was deleted, which Undo takes back; that Undo couldn't be saved; the
   * name is taken, by the tag called `name`; there are 30 tags; or another
   * change couldn't be saved.
   */
  readonly kind: 'tag_deleted' | 'tag_undo_failed' | 'tag_name_taken' | 'tags_full' | 'save_failed'
  /** The tag's name, or '' for a message that names nothing. */
  readonly name: string
}

export interface TagEditsSnapshot {
  /** The latest message, or null until the first. */
  readonly news: TagNews | null
}

/** What became of the name typed in New tag, or in the tag list. */
export type AddedTag =
  /** The tag with that name: new, or one you already had. */
  | { readonly type: 'tag'; readonly tagId: string }
  /** Nothing was typed, so nothing was added. */
  | { readonly type: 'nothing' }
  /** It couldn't be added, and a message says why. What was typed can be tried again. */
  | { readonly type: 'failed' }

export interface TagEdits {
  readonly getSnapshot: () => TagEditsSnapshot
  readonly subscribe: (listener: () => void) => () => void
  /** Adds a tag called `typed`, or finds the one that has that name, compared as names are. */
  readonly add: (typed: string) => Promise<AddedTag>
  /**
   * Gives the tag the name `typed`. Settles with 'done' when what was typed is
   * over: it is the name now, or it goes back to the one it was (nothing, the
   * same or a taken name, or the tag is gone). 'failed' if it couldn't be
   * saved: then it can be tried again.
   */
  readonly rename: (tagId: string, typed: string) => Promise<'done' | 'failed'>
  /** Deletes the tag at once. Settles with whether it is gone. */
  readonly remove: (tagId: string) => Promise<boolean>
  /**
   * Undo of the last delete (D-186): settles with the ID of the tag that is
   * back, or null, and then a message says why. If it couldn't be saved it can
   * be tried again. A second call while the first is under way does nothing.
   */
  readonly undoDelete: () => Promise<string | null>
}

type LogForTags = Pick<SessionLog, 'getSnapshot' | 'addTag' | 'renameTag' | 'deleteTag' | 'undeleteTag'>

/** Adds the tag the tag list asks for, and tells the list which one it is, by the name it has now: it may have been there already. */
export async function addForList(edits: Pick<TagEdits, 'add'>, log: Pick<SessionLog, 'getSnapshot'>, typed: string): Promise<TagCreateResult> {
  const added = await edits.add(typed)
  if (added.type !== 'tag') {
    return { type: 'failed' }
  }
  const { tags, lastReadTags } = log.getSnapshot()
  return { type: 'applied', tag: { id: added.tagId, name: tagInUse(tags ?? lastReadTags ?? [], added.tagId)?.name ?? typed } }
}

export function createTagEdits(log: LogForTags): TagEdits {
  let snapshot: TagEditsSnapshot = { news: null }
  const listeners = new Set<() => void>()
  /** The tag the last delete took, for Undo. */
  let deleted: Tag | null = null
  let undoing = false

  function say(kind: TagNews['kind'], name = ''): void {
    snapshot = { news: { count: (snapshot.news?.count ?? 0) + 1, kind, name } }
    for (const listener of listeners) {
      listener()
    }
  }

  /** The tag in use called `name`, as this tab knows the tags now. */
  const tagCalled = (name: string): Tag | undefined => log.getSnapshot().tags?.find((tag) => sameName(tag.name, name))

  async function add(typed: string): Promise<AddedTag> {
    const name = trimName(typed)
    if (name === '') {
      return { type: 'nothing' }
    }
    const had = tagCalled(name)
    if (had !== undefined) {
      return { type: 'tag', tagId: had.id }
    }
    const result = await log.addTag(name)
    if (result.type === 'applied') {
      return { type: 'tag', tagId: result.tag.id }
    }
    // Another tab added one with that name a moment before: this tab knows it by now.
    const added = result.type === 'refused' ? tagCalled(name) : undefined
    if (added !== undefined) {
      return { type: 'tag', tagId: added.id }
    }
    say(result.type === 'refused' && result.message === TAG_WORDS.tooMany ? 'tags_full' : 'save_failed')
    return { type: 'failed' }
  }

  async function rename(tagId: string, typed: string): Promise<'done' | 'failed'> {
    const name = trimName(typed)
    const { tags, lastReadTags } = log.getSnapshot()
    const nameNow = (tags ?? lastReadTags)?.find(({ id }) => id === tagId)?.name
    if (name === '' || name === nameNow) {
      return 'done'
    }
    const taken = (): Tag | undefined => {
      const other = tagCalled(name)
      return other?.id === tagId ? undefined : other
    }
    if (taken() === undefined) {
      const result = await log.renameTag(tagId, name)
      if (result.type === 'failed') {
        say('save_failed')
        return 'failed'
      }
    }
    // Known before, or only now: another tab gave a tag that name a moment ago.
    const other = taken()
    if (other !== undefined) {
      say('tag_name_taken', other.name)
    }
    return 'done'
  }

  async function remove(tagId: string): Promise<boolean> {
    const result = await log.deleteTag(tagId)
    if (result.type === 'failed') {
      say('save_failed')
      return false
    }
    if (result.type === 'applied') {
      deleted = result.tag
      say('tag_deleted', result.tag.name)
    }
    return true // Refused only when another tab has deleted it already.
  }

  async function undoDelete(): Promise<string | null> {
    const tag = deleted
    if (tag === null || undoing) {
      return null
    }
    undoing = true
    const result = await log.undeleteTag(tag.id)
    undoing = false
    if (result.type === 'failed') {
      say('tag_undo_failed')
      return null
    }
    deleted = deleted === tag ? null : deleted
    if (result.type === 'refused') {
      say(result.message === TAG_WORDS.tooMany ? 'tags_full' : 'save_failed')
      return null
    }
    return tag.id
  }

  return {
    getSnapshot: () => snapshot,
    subscribe: (listener) => {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
    add,
    rename,
    remove,
    undoDelete,
  }
}
