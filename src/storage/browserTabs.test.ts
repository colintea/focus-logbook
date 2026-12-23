import { describe, expect, it } from 'vitest'
import { browserTabs } from './browserTabs.ts'
import { DB_VERSION } from './db.ts'

// Spec 14, "Database version 7" (D-95, D-178): the app's Use here carries the
// version this code opens, so a slice 16 tab (version 5) is the older one.
describe('the browser parts the app gives the tab coordinator', () => {
  it('carry the database version this code opens: 7', () => {
    expect(browserTabs().databaseVersion).toBe(DB_VERSION)
    expect(browserTabs().databaseVersion).toBe(7)
  })
})
