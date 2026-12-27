import { readFileSync } from 'node:fs'
import { renderToString } from 'react-dom/server'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { BehindContext, usePageStatusRegion } from './behind.ts'
import { beforeStep } from './flight.ts'

/*
 * What of distraction-free's screen (D-188) can be tested without a browser:
 * a page's status region behind it, and the rules in bare.css and
 * flight.ts that are easy to break. The whole screen is in App.test.tsx, and
 * focus, sizes and movement are checked in a real browser.
 */

const read = (file: string): string => readFileSync(new URL(file, import.meta.url), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '')

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('a page’s own status region (P11)', () => {
  function Region({ text }: { readonly text: string }) {
    return usePageStatusRegion(text, 3)
  }

  it('says nothing behind distraction-free, where the shell does', () => {
    expect(renderToString(<Region text="Paused" />)).toBe('Paused')
    expect(renderToString(<BehindContext value><Region text="Paused" /></BehindContext>)).toBe('')
  })
})

describe('how it moves (flight.ts)', () => {
  it('with reduced motion nothing does (V4)', () => {
    vi.stubGlobal('window', { matchMedia: (query: string) => ({ matches: query === '(prefers-reduced-motion: reduce)' }) })
    expect(beforeStep(true, true)).toBeNull()
    expect(beforeStep(false, true)).toBeNull()
  })

  it('what starts from one keyframe says that it is the start: alone it would be the end, and the timer would fade away', () => {
    const alone = [...read('flight.ts').matchAll(/\.animate\(\[(\{[^{}]*\})\],/g)].map(([, keyframe]) => keyframe)
    expect(alone).toHaveLength(2)
    for (const keyframe of alone) {
      expect(keyframe).toContain('offset: 0')
    }
  })
})

describe('the styles (bare.css)', () => {
  const css = read('bare.css')
  const rule = (selector: string): string => css.split('}').find((part) => part.slice(0, part.indexOf('{')).trim() === selector) ?? ''

  it('the page behind takes no room and can’t be seen, but stays laid out, so nothing in it starts over (P7, V1)', () => {
    const behind = rule(".app-page[data-behind='true']")
    expect(behind).toContain('height: 0;')
    expect(behind).toContain('overflow: clip;')
    expect(behind).toContain('visibility: hidden;')
    expect(css).not.toContain('display: none')
  })

  it('a group stays while something in it shows keyboard focus, as in useFading.ts (F3)', () => {
    expect(css).toContain("[data-faded='true'] [data-fades]:not(:focus-visible, :has(:focus-visible))")
    expect(css).not.toMatch(/:focus(?!-visible)/)
  })

  it('the note’s margins are inside what slides, so closed it takes no room (S1)', () => {
    expect(rule('.bare > .notes')).toContain('margin: 0;')
    expect(rule('.bare .notes-text')).toMatch(/margin: 26px clamp\(8px, 3vw, 32px\) 42px;/)
  })
})
