import { readFileSync } from 'node:fs'
import { createRef } from 'react'
import { renderToString } from 'react-dom/server'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { BareMenu } from '../pages/BareMenu.tsx'
import { presetRecord } from '../testing/presets.ts'
import type { MenuView, OnceEdit } from '../timer/presetPanel.ts'
import { BehindContext, usePageStatusRegion } from './behind.ts'
import { beforeStep } from './flight.ts'

/*
 * What of distraction-free's screen (D-188) can be tested without a browser:
 * its menu, a page's status region behind it, and the rules in bare.css and
 * flight.ts that are easy to break. The whole screen is in App.test.tsx, and
 * focus, sizes and movement are checked in a real browser.
 */

const read = (file: string): string => readFileSync(new URL(file, import.meta.url), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '')

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('the menu', () => {
  const SHORT = presetRecord('0b9d2f4e-6a1c-4c3e-9f57-2d8e1a7b3c41', 'Short', { focusMinutes: 15, shortBreakMinutes: 5, longBreakMinutes: 15, longBreakAfter: 4 }, 1)
  const once: OnceEdit = { mode: 'focus', presetId: SHORT.id, text: '25', before: { minutes: 25, justOnce: false } }
  const presets: MenuView['presets'] = [
    { id: 'one', name: 'Pomodoro', lengths: '25 min, 5 min break', checked: true, inUse: true },
    { id: SHORT.id, name: 'Short', lengths: '15 min, 5 min break', checked: false, inUse: false },
  ]

  function render(view: MenuView | null, { isUnread = false, edit = once } = {}): string {
    const nothing = (): void => undefined
    return renderToString(
      <BareMenu once={edit} view={view} isUnread={isUnread} field={createRef()} presetInUse={createRef()} clock={createRef()} onEvent={nothing} onPressBeside={nothing} onPresets={nothing} />,
    )
  }
  const words = (html: string): string => html.replace(/<span class="tooltip[^>]*>[^<]*<\/span>/g, '').replace(/<[^>]+>/g, '|').replace(/\|+/g, '|')

  it('has the presets with their lengths and a check on the one in use, "Just this once", New preset and Edit', () => {
    const html = render({ presets, canAdd: true })
    expect(words(html)).toBe('|Pomodoro|25 min, 5 min break|Short|15 min, 5 min break|Just this once|15 to 180 minutes|min|New preset|Edit|')
    expect([...html.matchAll(/aria-pressed="(\w+)"/g)].map(([, pressed]) => pressed)).toEqual(['true', 'false'])
    expect(html).toMatch(/^<div id="bare-menu" class="bare-menu" popover="manual" role="dialog" aria-label="Preset"/)
  })

  it('at 12 presets there is no New preset (M6)', () => {
    expect(words(render({ presets, canAdd: false }))).toMatch(/\|min\|Edit\|$/)
  })

  it('presets that can’t be read: their one line and "Just this once", nothing else (M8)', () => {
    expect(words(render(null, { isUnread: true })).replace('&#x27;', "'")).toBe("|Presets can't be changed right now.|Just this once|15 to 180 minutes|min|")
  })

  it('on a break: only "Just this once" (M1)', () => {
    const html = render(null, { edit: { ...once, mode: 'short_break', text: '5' } })
    expect(words(html)).toMatch(/^\|Just this once\|[^|]+\|min\|$/)
    expect(html).toContain('data-alone="true"')
  })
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
