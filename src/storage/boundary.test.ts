import { readdirSync, readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

// D-84: the app reaches the browser database only through src/storage/, and
// the timer logic never imports idb, directly or through src/storage/. These
// checks read the source files, so a later import can't quietly cross the line.

const SRC = new URL('../', import.meta.url)

/** Every TypeScript file under src/, as a path relative to src/ with forward slashes. */
function sourceFiles(): string[] {
  return readdirSync(SRC, { recursive: true, encoding: 'utf8' })
    .map((path) => path.replaceAll('\\', '/'))
    .filter((path) => /\.tsx?$/.test(path))
}

/** The module specifiers a file imports from (static imports, re-exports and dynamic imports). */
function importsOf(path: string): string[] {
  const source = readFileSync(new URL(path, SRC), 'utf8')
  const specifiers = [...source.matchAll(/\bfrom\s+['"]([^'"]+)['"]|\bimport\s*\(?\s*['"]([^'"]+)['"]/g)]
  return specifiers.map((match) => match[1] ?? match[2])
}

describe('storage boundary (D-84)', () => {
  it('finds the source files it checks', () => {
    const files = sourceFiles()
    expect(files).toContain('storage/db.ts')
    expect(files).toContain('timer/timerStore.ts')
  })

  it('only src/storage/ imports idb, and of its app code only db.ts', () => {
    const importers = sourceFiles().filter((path) => importsOf(path).some((specifier) => specifier === 'idb' || specifier.startsWith('idb/')))
    const appImporters = importers.filter((path) => !/\.test\.tsx?$/.test(path))

    expect(importers.every((path) => path.startsWith('storage/'))).toBe(true)
    expect(appImporters).toEqual(['storage/db.ts'])
  })

  it('nothing in src/tabs/ imports src/storage/ or idb: the database version is passed in (D-95)', () => {
    const files = sourceFiles().filter((path) => path.startsWith('tabs/'))
    const offenders = files.filter((path) => importsOf(path).some((specifier) => specifier === 'idb' || specifier.includes('/storage/')))

    expect(files).toContain('tabs/tabCoordinator.ts')
    expect(offenders).toEqual([])
  })

  it('nothing in src/timer/ imports src/storage/ or idb', () => {
    const offenders = sourceFiles()
      .filter((path) => path.startsWith('timer/'))
      .filter((path) => importsOf(path).some((specifier) => specifier === 'idb' || specifier.includes('/storage/')))

    expect(offenders).toEqual([])
  })
})

describe('stats boundary (D-127)', () => {
  const statsFiles = (): string[] => sourceFiles().filter((path) => path.startsWith('stats/'))
  const appStatsFiles = (): string[] => statsFiles().filter((path) => !/\.test\.tsx?$/.test(path))

  it('nothing in src/stats/ imports src/storage/, idb or react: sessions, dates and filters are passed in', () => {
    const offenders = statsFiles().filter((path) =>
      importsOf(path).some(
        (specifier) => specifier === 'idb' || specifier.startsWith('idb/') || specifier.includes('/storage/') || specifier === 'react' || specifier.startsWith('react/') || specifier.startsWith('react-'),
      ),
    )

    expect(statsFiles()).toEqual(expect.arrayContaining(['stats/dates.ts', 'stats/dayTotals.ts', 'stats/streaks.ts', 'stats/heatMap.ts', 'stats/today.ts']))
    expect(offenders).toEqual([])
  })

  it("the stats code never reads the clock or the machine's time zone, and never logs", () => {
    const forbidden = /\bDate\.now\b|\bnew Date\b|\bperformance\.now\b|getTimezoneOffset|\bIntl\.|toLocale|\.get(?:FullYear|Month|Date|Day|Hours)\(|\bconsole\./
    const offenders = appStatsFiles().filter((path) => forbidden.test(readFileSync(new URL(path, SRC), 'utf8')))

    expect(offenders).toEqual([])
  })
})
