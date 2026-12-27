import { createContext, useContext } from 'react'
import { isTucked, type TuckedAway } from './sidebarView.ts'
import { NONE_TUCKED } from './tuckedTags.ts'

/** What the shell knows about the tags that a tag list on a page needs (D-186). */
export interface TagsHere {
  /** The ones the sidebar tucks away: the list shows them only when you type. */
  readonly away: TuckedAway
  /** The ID of the tag whose page this is, or null on any other page: a session given another tag leaves it. */
  readonly pageTag: string | null
}

/** Provided by the shell around the page, the same object until something in it changes. */
export const TagsHereContext = createContext<TagsHere>({ away: { tucked: NONE_TUCKED, onCard: null }, pageTag: null })

/** For the tag lists alone, on the card and in an open row: nothing else on a page draws again when a tag tucks away. */
export function useTagsHere(): { readonly isTucked: (tagId: string) => boolean; readonly pageTag: string | null } {
  const { away, pageTag } = useContext(TagsHereContext)
  return { isTucked: (tagId) => isTucked(tagId, away), pageTag }
}
