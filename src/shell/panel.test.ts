import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { NARROW_QUERY, type Panel, PANEL_AT_REST, type PanelEvent, panelKey, type PanelKeyPress, panelStep } from './panel.ts'

/** The panel after these events, from closed. */
const after = (...events: PanelEvent[]): Panel => events.reduce(panelStep, PANEL_AT_REST)
const OPEN: PanelEvent = { type: 'open' }

describe('the sidebar as a panel (D-160, spec 14)', () => {
  it('opens with focus on the current page’s link', () => {
    expect(after(OPEN)).toEqual({ open: true, focus: 'link' })
  })

  it('closes with focus back on the button: Esc, a click beside it, a page picked, and any other change of page', () => {
    expect(after(OPEN, { type: 'close' })).toEqual({ open: false, focus: 'button' })
    expect(after(OPEN, { type: 'page_changed' })).toEqual({ open: false, focus: 'button' })
  })

  it('in a wide window picking a page changes nothing: focus stays on its link', () => {
    expect(after({ type: 'close' })).toBe(PANEL_AT_REST)
    expect(after({ type: 'page_changed' })).toBe(PANEL_AT_REST)
  })

  it('widening the window closes it and leaves focus in the sidebar', () => {
    expect(after(OPEN, { type: 'widened', focusIn: 'sidebar' })).toEqual({ open: false, focus: null })
  })

  it('widening with focus in the buttons at the top left, which go, moves it to the current page’s link', () => {
    expect(after({ type: 'widened', focusIn: 'menu' })).toEqual({ open: false, focus: 'link' })
    expect(after({ type: 'widened', focusIn: 'elsewhere' })).toBe(PANEL_AT_REST)
  })

  it('narrowing with focus in the sidebar moves it to the button; anywhere else it stays', () => {
    expect(after({ type: 'narrowed', focusIn: 'sidebar' })).toEqual({ open: false, focus: 'button' })
    expect(after({ type: 'narrowed', focusIn: 'elsewhere' })).toBe(PANEL_AT_REST)
  })

  it('Undo, pressed over it, closes it and leaves focus to Undo, which puts it on the main button (M4, M7)', () => {
    expect(after(OPEN, { type: 'undone' })).toEqual({ open: false, focus: null })
    expect(after({ type: 'undone' })).toBe(PANEL_AT_REST)
  })

  it('is asked to move focus again each time, not only the first', () => {
    const second = after(OPEN, { type: 'close' }, OPEN, { type: 'close' })
    expect(second).toEqual({ open: false, focus: 'button' })
    expect(second).not.toBe(after(OPEN, { type: 'close' }))
  })
})

describe('keys while the panel is open', () => {
  const press = (key: string, held: Partial<PanelKeyPress> = {}): PanelKeyPress => ({ key, ctrlKey: false, metaKey: false, altKey: false, ...held })

  it('Esc closes the panel, and nothing behind it hears the key', () => {
    expect(panelKey(press('Escape'))).toBe('close')
  })

  it('letters aren’t passed to the page, where E, S and T would open something that can’t be reached', () => {
    for (const key of ['e', 's', 't', 'S', '1']) {
      expect(panelKey(press(key))).toBe('hold')
    }
  })

  it('everything else works as always: Tab, Enter, Space, arrows, and the browser’s own shortcuts', () => {
    for (const key of ['Tab', 'Enter', ' ', 'ArrowDown', 'F5']) {
      expect(panelKey(press(key))).toBe('pass')
    }
    expect(panelKey(press('r', { ctrlKey: true }))).toBe('pass')
    expect(panelKey(press('r', { metaKey: true }))).toBe('pass')
    expect(panelKey(press('d', { altKey: true }))).toBe('pass')
  })

  it('with the cursor in the New tag field every key is the field’s: letters are typed, and Esc closes the field before the panel (B8)', () => {
    for (const key of ['e', 'S', '1', ' ', 'Enter', 'Escape', 'Tab']) {
      expect(panelKey(press(key), true)).toBe('pass')
    }
    // The next Esc, with focus back on New tag.
    expect(panelKey(press('Escape'), false)).toBe('close')
  })
})

describe('the width where the sidebar becomes a panel', () => {
  it('is under 796 px, and not 796 px itself, in the code and in both stylesheets', () => {
    expect(NARROW_QUERY).toBe('(width < 796px)')
    for (const file of ['Sidebar.css', 'Shell.css']) {
      const css = readFileSync(new URL(file, import.meta.url), 'utf8')
      const widths = css.match(/@media[^{]*width[^{]*(?=\{)/g)?.map((query) => query.trim())
      expect(widths, file).toEqual([`@media ${NARROW_QUERY}`])
    }
  })
})
