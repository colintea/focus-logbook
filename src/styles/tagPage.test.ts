import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

// Start a session in a narrow window (handoff 4.7; D-186): up to 560 px it
// has a row of its own under the name, never a place beside the options
// button. Nothing here lays out a page, so this keeps the rules that make it so.

const read = (file: string): string => readFileSync(new URL(file, import.meta.url), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '')

/** What `selector` says in `css`, outside any media query, or inside the one given. */
function rulesOf(css: string, selector: string, media: string | null = null): string {
  const inMedia = [...css.matchAll(/@media ([^{]+) \{((?:[^{}]+\{[^{}]*\})*)\s*\}/g)]
  const part = media === null ? inMedia.reduce((rest, [query]) => rest.replace(query, ''), css) : (inMedia.find(([, query]) => query === media)?.[2] ?? '')
  return [...part.matchAll(/([^{}]+)\{([^{}]*)\}/g)].filter(([, selectors]) => selectors.trim() === selector).map(([, , body]) => body).join('')
}

describe('Start a session up to 560 px', () => {
  const css = read('../pages/TagPage.css')

  it('takes a whole row, after the name and the options', () => {
    expect(css.match(/@media[^{]*width[^{]*(?=\{)/g)?.map((query) => query.trim())).toEqual(['@media (width <= 560px)'])
    const narrow = rulesOf(css, '.tag-start', '(width <= 560px)')
    expect(narrow).toContain('flex: 0 0 100%;')
    expect(narrow).toContain('order: 1;')
    expect(rulesOf(read('../App.css'), '.page-header')).toContain('flex-wrap: wrap;')
  })

  it('and in a wider window it is beside the name', () => {
    expect(rulesOf(css, '.tag-start')).toContain('flex: none;')
  })
})
