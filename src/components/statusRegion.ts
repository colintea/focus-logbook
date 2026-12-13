/**
 * What a polite status region holds, so that each announcement is read out
 * once, even in the same words as the last one (D-107: picking the tag
 * already chosen says "AZ-104 study chosen" again).
 *
 * Screen readers read a status region when its text changes, so the same
 * words written again are silent. New words are written at once. Words that
 * repeat what the region already holds are said again by clearing the region
 * first and writing them back SAY_AGAIN_MS later: by then the browser has told
 * screen readers that the region is empty, so the words coming back are a
 * change. Written in the same moment, the two changes would cancel out. The
 * region element itself stays in the page all the time, since a live region
 * that has just been added is often not read.
 *
 * Each announcement comes with a count that goes up with every new one (the
 * timer store's announcementCount); the same count with other words means the
 * words were replaced, not announced (cleared when the timer leaves the tab,
 * say), and they are shown as they are.
 */

/**
 * How long the region stays empty before repeated words are written back:
 * 100 ms, as in Angular CDK's LiveAnnouncer, which clears and rewrites for
 * the same reason (NVDA with Chrome doesn't read identical words again
 * otherwise). Short enough not to be noticed, several frames long.
 */
export const SAY_AGAIN_MS = 100

/** The latest announcement: its words, and how many announcements have been made. */
export interface Announcement {
  readonly text: string
  readonly count: number
}

export interface StatusRegion {
  /** What the region holds now. */
  readonly text: string
  /** Words to write SAY_AGAIN_MS after the region was cleared, or null when nothing waits. */
  readonly pending: string | null
  /** The count of the last announcement taken in. */
  readonly count: number
}

/** The region as the page first shows it: the latest words, as they are. */
export function statusRegionStart(latest: Announcement): StatusRegion {
  return { text: latest.text, pending: null, count: latest.count }
}

/**
 * The region once `latest` is taken in; the same object when nothing changes.
 * A new announcement in new words is written at once. One in the words the
 * region holds clears it, and they wait to be written back (statusRegionSaid).
 * While words wait, the newest announcement replaces them and the wait starts
 * again, so only the newest is read.
 */
export function statusRegionNext(region: StatusRegion, latest: Announcement): StatusRegion {
  const { text, count } = latest
  if (count === region.count) {
    // Nothing new announced: words that were replaced are shown as they are, and a wait ends.
    const shown = region.pending ?? region.text
    return text === shown ? region : { text, pending: null, count }
  }
  if (text === '') {
    return { text: '', pending: null, count }
  }
  if (region.pending !== null || text === region.text) {
    return { text: '', pending: text, count }
  }
  return { text, pending: null, count }
}

/** The region SAY_AGAIN_MS after it was cleared: the waiting words written back. */
export function statusRegionSaid(region: StatusRegion): StatusRegion {
  return region.pending === null ? region : { text: region.pending, pending: null, count: region.count }
}
