import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

// Slice R3b (D-156, D-175): which parts of Today go quiet. How they look then,
// and that they come back, is checked in a browser; this reads the stylesheet,
// so a part can't join or leave them quietly. The numbers in the names (G1 to
// G6) are the checks in the slice's plan.

describe('the parts that fade, in quiet.css', () => {
  const css = readFileSync(new URL('./quiet.css', import.meta.url), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '')
  /** Every selector that is turned quiet, inside @media or not. */
  const turned = [...css.matchAll(/([^{};]+)\{\s*--quiet:\s*1;/g)].map(([, selector]) => selector.trim().replace(/\s+/g, ' '))

  it('are the sidebar, Today’s header, the list and the quiet line: not the card, the trouble line or the preset row (G1, G2)', () => {
    expect(turned).toEqual([
      ".app[data-quiet='true'] :is(.timer > .page-header, .finished, .timer-line):not(:hover, :focus-within)",
      ".app[data-quiet='true'] .sidebar:not(:hover, :focus-within)",
    ])
  })

  it('the line about trouble has no rule here at all, and none of its own that fades it (R4: S4)', () => {
    expect(css).not.toContain('trouble')
    const own = readFileSync(new URL('./TroubleRow.css', import.meta.url), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '')
    expect(own).not.toMatch(/opacity|--quiet|transition/)
  })

  it('the sidebar only beside the page: as a panel over it, it never fades, and keeps its own transition (G5, G6)', () => {
    // The same width as panel.ts, the other way round.
    const [outside, inside] = css.split('@media (width >= 796px)')
    expect(inside).toContain(".app[data-quiet='true'] .sidebar:not(:hover, :focus-within)")
    expect(inside).toMatch(/\.sidebar \{\s*transition: --quiet/)
    expect([...outside.matchAll(/([^{}]+)\{[^{}]*transition:/g)].map(([, selector]) => selector)).not.toContainEqual(expect.stringContaining('.sidebar'))
  })
})
