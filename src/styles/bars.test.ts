import { readFileSync } from 'node:fs'
import { renderToString } from 'react-dom/server'
import { createElement } from 'react'
import { describe, expect, it } from 'vitest'
import { HistoryContent } from '../pages/HistoryPage.tsx'
import { historyHalf, historyNumbers } from '../stats/history.ts'
import { sessionOn } from '../testing/sessions.ts'

// The colors of History's bars (slice R7b, G3; handoff 4.6): today's is blue,
// and a day with nothing is a thin line, today too. Which of the rules in the
// stylesheet wins is worked out here as a browser does it, by specificity and
// then by order, for the markup the page really has.

/** One element: what a selector can ask about it. */
interface Element {
  readonly classes: readonly string[]
  readonly data: Readonly<Record<string, string>>
}

const CSS = readFileSync(new URL('../pages/HistoryPage.css', import.meta.url), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '')

/** The classes and data attributes a part of a selector asks for: all the bars' rules are made of. */
const asksFor = (part: string): readonly string[] => part.match(/\.[\w-]+|\[data-[\w-]+='[^']*'\]/g) ?? []

function matches(part: string, { classes, data }: Element): boolean {
  return asksFor(part).every((one) => {
    const attribute = /^\[data-([\w-]+)='([^']*)'\]$/.exec(one)
    return attribute === null ? classes.includes(one.slice(1)) : data[attribute[1]] === attribute[2]
  })
}

/** The background of a bar in its day. */
function backgroundOf(day: Element, bar: Element): string | null {
  let winner: { readonly weight: number; readonly color: string } | null = null
  for (const [, selectors, body] of CSS.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    const color = /background-color:\s*var\((--[\w-]+)\)/.exec(body)?.[1]
    for (const selector of selectors.split(',').map((one) => one.trim())) {
      const parts = selector.split(/\s+/)
      const isMatch = parts.length <= 2 && asksFor(selector).join('') === parts.join('') && matches(parts[parts.length - 1], bar) && (parts.length === 1 || matches(parts[0], day))
      const weight = asksFor(selector).length
      if (color !== undefined && isMatch && (winner === null || weight >= winner.weight)) {
        winner = { weight, color }
      }
    }
  }
  return winner?.color ?? null
}

const elementOf = (tag: string): Element => ({
  classes: (/class="([^"]*)"/.exec(tag)?.[1] ?? '').split(' '),
  data: Object.fromEntries([...tag.matchAll(/data-([\w-]+)="([^"]*)"/g)].map(([, name, value]) => [name, value])),
})

/** The bars' colors on a page whose only session is on `date`, today being Wednesday, December 23, 2026. */
function colorsWith(date: string): (string | null)[] {
  const today = '2026-12-23'
  const numbers = historyNumbers([sessionOn(date)], today)
  if (numbers === null) {
    throw new Error('No numbers')
  }
  const html = renderToString(createElement(HistoryContent, { isEmpty: false, shown: { numbers, half: historyHalf(numbers, today, 0) }, onStep: () => undefined, spoken: '' }))
  return [...html.matchAll(/(<li [^>]*class="history-bar-day"[^>]*>).*?(<span [^>]*class="history-bar"[^>]*>)/g)].map(([, day, bar]) => backgroundOf(elementOf(day), elementOf(bar)))
}

const LINE = '--color-line'

describe("the bars' colors", () => {
  it("today's is blue, and the others have the bars' own color", () => {
    expect(colorsWith('2026-12-23')).toEqual([LINE, LINE, LINE, LINE, LINE, LINE, '--color-accent'])
  })

  it("R7b G3: today's with nothing is the thin line, not blue", () => {
    expect(colorsWith('2026-12-22')).toEqual([LINE, LINE, LINE, LINE, LINE, '--color-chart-bar', LINE])
  })
})
