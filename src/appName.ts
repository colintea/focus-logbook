/**
 * The app's name as people read it (D-146), kept in this one place. The repo,
 * the database, the storage keys, and the lock and channel names keep the old
 * name, so nothing saved is lost. index.html needs a copy of its own for its
 * title before the app loads; appName.test.ts keeps the two in step.
 */
export const APP_NAME = 'Wellspent'

/** The browser tab's title on a page, with no timer running (handoff 4.17): "History · Wellspent". */
export function pageTitle(page: string): string {
  return `${page} · ${APP_NAME}`
}
