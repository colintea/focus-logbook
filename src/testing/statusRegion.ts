/**
 * For tests only (the app never imports it): what a screen reader hears from
 * a status region, as useStatusRegion drives it (statusRegion.ts).
 */

import { type Announcement, statusRegionNext, statusRegionSaid, statusRegionStart } from '../components/statusRegion.ts'

/**
 * The words read out from a status region given these announcements in turn,
 * each settled before the next (repeated words cleared and written back
 * after SAY_AGAIN_MS): a change to new words is heard, and so is the same
 * words written back after the region was emptied.
 */
export function heard(sequence: readonly Announcement[]): string[] {
  let region = statusRegionStart({ text: '', count: 0 })
  const said: string[] = []
  for (const announcement of sequence) {
    const before = region.text
    region = statusRegionNext(region, announcement)
    const cleared = before !== '' && region.text === ''
    if (region.pending !== null) {
      region = statusRegionSaid(region)
    }
    if (region.text !== '' && (region.text !== before || cleared)) {
      said.push(region.text)
    }
  }
  return said
}
