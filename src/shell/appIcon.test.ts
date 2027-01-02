import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

// The app's icon (slice R16; handoff 3.5, D-199): two ticks that make a W, one
// file for the browser's tab and the sidebar. Where it is in the sidebar's
// markup is in App.test.tsx, and how it looks there, and that it fades with the
// sidebar, is checked in a browser. I1 to I5 are the checks of the brief.

const ROOT = new URL('../../', import.meta.url)
const read = (file: string): string => readFileSync(new URL(file, ROOT), 'utf8')
const withoutComments = (text: string): string => text.replace(/<!--[\s\S]*?-->|\/\*[\s\S]*?\*\//g, '')

const svg = withoutComments(read('public/favicon.svg'))
const images = [...read('src/shell/Sidebar.tsx').matchAll(/<img\b[^>]*>/g)].map(([image]) => image)

describe('the app’s icon', () => {
  it('is the two ticks on gold, with the handoff’s paths, colors and widths, and nothing else (I1)', () => {
    expect(svg).toMatch(/<svg [^>]*viewBox="0 0 32 32">/)
    expect([...svg.matchAll(/<(rect|path|circle|line|polyline|text|image|use)\b([^>]*?)\/?>/g)].map(([, kind, attributes]) => `${kind}${attributes}`)).toEqual([
      'rect width="32" height="32" rx="8" fill="#f2b93b"',
      'path d="M5.8 13.2L10.8 22.4L15.9 13" stroke="#b47f0c"',
      'path d="M15.9 13L21 22.4L26.8 8.8" stroke="#2a1f05"',
    ])
    expect(svg).toContain('<g fill="none" stroke-width="3.3" stroke-linecap="round" stroke-linejoin="round">')
  })

  it('looks the same in light and dark: it has no style of its own (I4)', () => {
    expect(svg).not.toMatch(/<style|prefers-color-scheme|currentColor|var\(/)
  })

  it('is the same file in the tab and in the sidebar (I2)', () => {
    const tab = /<link rel="icon" type="image\/svg\+xml" href="([^"]*)"/.exec(withoutComments(read('index.html')))?.[1]
    expect(tab).toBe('/favicon.svg')
    expect(images).toHaveLength(1)
    expect(images[0]).toContain(`src="${tab}"`)
  })

  it('isn’t read out: the name is beside it (I3)', () => {
    expect(images[0]).toContain(' alt="" ')
    expect(images[0]).not.toMatch(/aria-|title=/)
  })

  it('is 20 px, 9 px before the name, which starts where the other names do: 9 + 20 + 9 is 10 + 18 + 10 (I2)', () => {
    const css = withoutComments(read('src/shell/Sidebar.css'))
    const rule = (selector: string): string => css.split('}').find((one) => one.trim().startsWith(selector)) ?? ''
    expect(images[0]).toContain('width="20" height="20"')
    expect(rule('.sidebar-brand {')).toMatch(/gap: 9px;[^}]*padding: 0 10px 18px 9px;/)
    expect(rule('.sidebar-row,')).toMatch(/gap: 10px;\s*padding: 8px 10px;/)
  })
})
