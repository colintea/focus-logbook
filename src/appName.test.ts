import { globSync, readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { APP_NAME, pageTitle } from './appName.ts'
import { DB_NAME } from './storage/db.ts'
import { HANDOVER_LOCK, TAB_CHANNEL, TIMER_LOCK } from './tabs/tabCoordinator.ts'
import { THEME_STORAGE_KEY } from './theme/theme.ts'
import { NOTIFICATION_TAG } from './timer/alertDevice.ts'

// The name people read is Wellspent; what's saved and shared between tabs
// keeps its old names (D-146).

const ROOT = new URL('../', import.meta.url)
const textOf = (file: string): string => readFileSync(new URL(file, ROOT), 'utf8')

describe("the app's name (D-146)", () => {
  it('is Wellspent, and a page’s title ends with it', () => {
    expect(APP_NAME).toBe('Wellspent')
    expect(pageTitle('History')).toBe('History · Wellspent')
  })

  it('index.html, which needs a copy of its own, has the same name', () => {
    expect(textOf('index.html').match(/<title>([^<]*)<\/title>/)?.[1]).toBe(APP_NAME)
  })

  it('no text in the app’s own code or in index.html says Logbook: only comments and names in the code do', () => {
    const files = globSync('src/**/*.{ts,tsx}', { cwd: ROOT }).filter((file) => !/\.test\.|[\\/]testing[\\/]/.test(file))
    expect(files.length).toBeGreaterThan(50)
    const saying = files.filter((file) => {
      const code = textOf(file.replaceAll('\\', '/'))
        .replace(/\/\*[\s\S]*?\*\//g, '')
        .replace(/(^|\s)\/\/.*$/gm, '')
      return /\bLogbook\b/.test(code)
    })
    expect(saying).toEqual([])
    expect(textOf('index.html')).not.toContain('Logbook')
  })

  it('the database, the storage keys, the locks, the channel and the notification’s tag keep their names', () => {
    expect({ DB_NAME, THEME_STORAGE_KEY, TIMER_LOCK, HANDOVER_LOCK, TAB_CHANNEL, NOTIFICATION_TAG }).toEqual({
      DB_NAME: 'logbook',
      THEME_STORAGE_KEY: 'logbook.theme',
      TIMER_LOCK: 'logbook.timer',
      HANDOVER_LOCK: 'logbook.timer.handover',
      TAB_CHANNEL: 'logbook',
      NOTIFICATION_TAG: 'logbook-alert',
    })
  })
})
