import { describe, expect, it } from 'vitest'
import { browserTabs } from './browserTabs.ts'
import { DB_VERSION } from './db.ts'

// Spec 14, "Database version 5" (D-95, D-114): the app's Use here carries the
// version this code opens, so a 9c tab (version 4) is the older one.
describe('the browser parts the app gives the tab coordinator', () => {
  it('carry the database version this code opens: 5', () => {
    expect(browserTabs().databaseVersion).toBe(DB_VERSION)
    expect(browserTabs().databaseVersion).toBe(5)
  })
})
