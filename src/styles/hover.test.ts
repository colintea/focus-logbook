import { globSync, readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

// Hover still shows (slice R2). In the light theme the page (bg) and the card
// (surface) are both white, so a control that turns one of them on hover, or
// while what it opens is open, would show nothing. They turn the hover color,
// which is see-through and shows on any background. The styles are read from
// the CSS files themselves, so an old habit can't come back quietly.

interface Rule {
  readonly file: string
  readonly selector: string
  readonly body: string
}

const SRC = new URL('../', import.meta.url)

/** Every rule of every stylesheet, those inside @media and @supports too, without the comments. */
const RULES: readonly Rule[] = globSync('**/*.css', { cwd: SRC }).flatMap((file) => {
  const css = readFileSync(new URL(file.replaceAll('\\', '/'), SRC), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '')
  return [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].map(([, selector, body]) => ({
    file: file.replaceAll('\\', '/'),
    selector: selector.trim().replace(/\s+/g, ' '),
    body,
  }))
})

const HOVER_RULES = RULES.filter(({ selector }) => /:hover|\[aria-expanded='true'\]/.test(selector))

describe('hover', () => {
  it('finds the hover rules in the stylesheets', () => {
    expect(HOVER_RULES.map(({ file }) => file)).toEqual(expect.arrayContaining(['pages/PresetPanel.css', 'pages/TagPicker.css', 'pages/TagPage.css', 'shell/Sidebar.css']))
  })

  it('never turns a control the color of the page or the card, which are both white in light', () => {
    const invisible = HOVER_RULES.filter(({ body }) => /background(?:-color)?:\s*var\(--color-(?:surface|bg)\)/.test(body))
    expect(invisible.map(({ file, selector }) => `${file}: ${selector}`)).toEqual([])
  })
})
