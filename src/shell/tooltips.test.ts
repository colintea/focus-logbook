import { globSync, readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { NO_TOOLTIPS, type TooltipEvent, type Tooltips, tooltipShown, tooltipStep, tooltipWait, TOOLTIP_STAY_MS, TOOLTIP_WAIT_MS } from './tooltips.ts'

// When a tooltip shows, and which there are (spec 6.3, 14; D-126, D-180). W1
// and T1 to T9 are the checks of the brief. What needs a real mouse, finger or
// focus is checked in a headless browser: that these events are sent, that the
// mouse can go onto a tooltip (T6), and that a tap shows none (T8).

type Event = TooltipEvent<string>

const START: Tooltips<string> = NO_TOOLTIPS
const after = (...events: Event[]): Tooltips<string> => events.reduce<Tooltips<string>>(tooltipStep, START)
/** What shows at `at` after these events. */
const shownAt = (at: number, ...events: Event[]): string | null => tooltipShown(after(...events), at)

const mouse = (on: string | null, at: number): Event => ({ type: 'point', on, at })
const press = (on: string): Event => ({ type: 'press', on })
const escape = (at: number): Event => ({ type: 'escape', at })
/** Focus from the keyboard, or from a click, which doesn't show it (:focus-visible). */
const tab = (on: string | null): Event => ({ type: 'focus', on, visible: on !== null })
const clicked = (on: string): Event => ({ type: 'focus', on, visible: false })
const finger: Event = { type: 'input', finger: true }
const key: Event = { type: 'input', finger: false }
const LATER = 60_000

describe('with the mouse', () => {
  it('shows after 0.6 seconds on the same button: not at 599 ms, but at 600 (T1)', () => {
    expect(TOOLTIP_WAIT_MS).toBe(600)
    expect(shownAt(1000, mouse('plus', 1000))).toBeNull()
    expect(shownAt(1599, mouse('plus', 1000))).toBeNull()
    expect(shownAt(1600, mouse('plus', 1000))).toBe('plus')
    expect(shownAt(LATER, mouse('plus', 1000))).toBe('plus')
  })

  it('says when the clock changes what shows next: when one is due, and when one that was left goes (T1, T6)', () => {
    expect(tooltipWait(after(mouse('plus', 1000)), 1000)).toBe(600)
    expect(tooltipWait(after(mouse('plus', 1000)), 1599)).toBe(1)
    expect(tooltipWait(after(mouse('plus', 1000)), 1600)).toBeNull()
    expect(tooltipWait(after(mouse('plus', 0), mouse(null, 700)), 700)).toBe(120)
    // One goes, then the next one comes.
    expect(tooltipWait(after(mouse('plus', 0), mouse('delete', 700)), 710)).toBe(110)
    expect(tooltipWait(after(mouse('plus', 0), mouse('delete', 700)), 820)).toBe(480)
    for (const events of [[], [mouse('plus', 1000), mouse(null, 1100)], [mouse('plus', 1000), press('plus')], [tab('plus')]]) {
      expect(tooltipWait(after(...events), 1200)).toBeNull()
    }
  })

  it('moving past shows nothing, and each button waits for itself (T1)', () => {
    expect(shownAt(LATER, mouse('rename', 0), mouse(null, 599))).toBeNull()
    const past = [mouse('rename', 0), mouse('delete', 500)]
    expect(shownAt(700, ...past)).toBeNull()
    expect(shownAt(1099, ...past)).toBeNull()
    expect(shownAt(1100, ...past)).toBe('delete')
    // Also right after another one showed, which goes first.
    const next = [mouse('rename', 0), mouse('delete', 900)]
    expect(shownAt(1019, ...next)).toBe('rename')
    expect(shownAt(1020, ...next)).toBeNull()
    expect(shownAt(1499, ...next)).toBeNull()
    expect(shownAt(1500, ...next)).toBe('delete')
  })

  it('coming back starts the wait again (T1)', () => {
    const back = [mouse('plus', 0), mouse(null, 500), mouse('plus', 550)]
    expect(shownAt(1149, ...back)).toBeNull()
    expect(shownAt(1150, ...back)).toBe('plus')
  })

  it('stays from the button onto its tooltip and back, for as long as the mouse is there, and goes when it leaves (T6)', () => {
    const state = after(mouse('plus', 0))
    // The browser reports the tooltip as its button (followTooltips.ts): nothing changes, and the wait doesn't start again.
    expect(tooltipStep(state, mouse('plus', 700))).toBe(state)
    expect(tooltipShown(state, LATER)).toBe('plus')
    expect(shownAt(820, mouse('plus', 0), mouse(null, 700))).toBeNull()
  })

  it('stays 0.12 seconds after the mouse left, so it can get there past the button’s side, over another button too (T6)', () => {
    expect(TOOLTIP_STAY_MS).toBe(120)
    const left = [mouse('plus', 0), mouse(null, 700)]
    expect(shownAt(819, ...left)).toBe('plus')
    expect(shownAt(820, ...left)).toBeNull()
    expect(shownAt(LATER, ...left, mouse('plus', 819))).toBe('plus')
    expect(shownAt(LATER, mouse('plus', 0), mouse('delete', 700), mouse(null, 750), mouse('plus', 819))).toBe('plus')
    // Too late: it went, and coming back is a new wait.
    expect(shownAt(1419, ...left, mouse('plus', 820))).toBeNull()
    expect(shownAt(1420, ...left, mouse('plus', 820))).toBe('plus')
  })

  it('one that wasn’t showing doesn’t stay, and a press or Esc ends the stay (T3, T5, T6)', () => {
    expect(shownAt(610, mouse('plus', 0), mouse(null, 590))).toBeNull()
    expect(shownAt(710, mouse('plus', 0), press('plus'), mouse(null, 700))).toBeNull()
    expect(shownAt(LATER, mouse('plus', 0), press('plus'), mouse(null, 700), mouse('plus', 710))).toBe('plus')
    expect(shownAt(1300, mouse('plus', 0), press('plus'), mouse(null, 700), mouse('plus', 710))).toBeNull()
    expect(shownAt(720, mouse('plus', 0), mouse(null, 700), escape(710))).toBeNull()
    expect(shownAt(720, mouse('plus', 0), mouse('delete', 700), press('delete'))).toBeNull()
  })
})

describe('a press', () => {
  it('hides it until the mouse has left the button and come back (T3)', () => {
    const pressed = [mouse('pop out', 0), press('pop out')]
    expect(shownAt(700, ...pressed)).toBeNull()
    expect(shownAt(LATER, ...pressed)).toBeNull()
    // Its name changed under the mouse: the browser says again that it is there.
    expect(shownAt(LATER, ...pressed, mouse('pop out', 800))).toBeNull()
    const back = [...pressed, mouse(null, 1000), mouse('pop out', 2000)]
    expect(shownAt(2599, ...back)).toBeNull()
    expect(shownAt(2600, ...back)).toBe('pop out')
  })

  it('before it shows, keeps it from showing (T3)', () => {
    expect(shownAt(600, mouse('pop out', 0), press('pop out'))).toBeNull()
    expect(shownAt(LATER, mouse('pop out', 0), press('pop out'))).toBeNull()
  })

  it('gives the button focus, which doesn’t bring it back either (T3)', () => {
    expect(shownAt(LATER, mouse('pop out', 0), press('pop out'), clicked('pop out'), press('pop out'))).toBeNull()
    // Focus was on it from the keyboard already: the press hides it for that too.
    const pressed = [tab('pop out'), mouse('pop out', 0), press('pop out')]
    expect(shownAt(LATER, ...pressed)).toBeNull()
    expect(shownAt(LATER, ...pressed, mouse(null, 900))).toBeNull()
  })

  it('on another button leaves it alone (T3)', () => {
    const state = after(mouse('plus', 0))
    expect(tooltipStep(state, press('delete'))).toBe(state)
  })
})

describe('with the keyboard', () => {
  it('shows at once, and goes with focus (T4)', () => {
    expect(shownAt(0, tab('settings'))).toBe('settings')
    expect(shownAt(0, tab('settings'), tab(null))).toBeNull()
    expect(shownAt(0, tab('settings'), tab(null), tab('pop out'))).toBe('pop out')
  })

  it('focus that doesn’t show itself, from a click, shows none (T4)', () => {
    expect(shownAt(LATER, clicked('settings'))).toBeNull()
  })

  it('a press by key hides it like a click, until focus has left and come back (T4)', () => {
    expect(shownAt(LATER, tab('pop out'), press('pop out'))).toBeNull()
    expect(shownAt(LATER, tab('pop out'), press('pop out'), tab(null), tab('pop out'))).toBe('pop out')
  })

  it('another window in front hides it. Back here, one that was pressed or closed stays hidden: focus never left (T3, T4)', () => {
    const away: Event = { type: 'window_left' }
    expect(shownAt(0, tab('pop out'), away)).toBeNull()
    expect(shownAt(0, tab('pop out'), away, tab('pop out'))).toBe('pop out')
    // The pop-out it opened took focus, and gives it back.
    expect(shownAt(0, tab('pop out'), press('pop out'), away, tab('pop out'))).toBeNull()
    expect(shownAt(0, tab('pop out'), escape(0), away, tab('pop out'))).toBeNull()
    // Clicked, so without a ring. Some browsers show one when the window comes back.
    expect(shownAt(LATER, clicked('pop out'), away, tab('pop out'))).toBeNull()
  })
})

describe('Esc', () => {
  it('hides it, with the mouse or the keyboard, until either comes anew (T5)', () => {
    expect(shownAt(LATER, mouse('plus', 0), escape(700))).toBeNull()
    expect(shownAt(LATER, tab('plus'), escape(0))).toBeNull()
    expect(shownAt(LATER, mouse('plus', 0), escape(700), mouse(null, 800), mouse('plus', 900))).toBe('plus')
    expect(shownAt(LATER, tab('plus'), escape(0), tab(null), tab('plus'))).toBe('plus')
  })

  it('hides both reasons at once: none shows up behind the one it closed (T5, T7)', () => {
    expect(shownAt(LATER, tab('plus'), mouse('delete', 0), escape(700))).toBeNull()
    expect(shownAt(LATER, tab('plus'), mouse('plus', 0), escape(700))).toBeNull()
  })

  it('with none showing does nothing here: the wait goes on (T5)', () => {
    const waiting = after(mouse('plus', 0))
    expect(tooltipStep(waiting, escape(300))).toBe(waiting)
  })
})

describe('the mouse on one button and keyboard focus on another', () => {
  it('shows one: the one that came last (T7)', () => {
    const mouseLast = [tab('plus'), mouse('settings', 1000)]
    // Until the mouse has waited, the other one stays.
    expect(shownAt(1599, ...mouseLast)).toBe('plus')
    expect(shownAt(1600, ...mouseLast)).toBe('settings')
    const focusLast = [mouse('settings', 0), tab('plus')]
    expect(shownAt(300, ...focusLast)).toBe('plus')
    expect(shownAt(LATER, ...focusLast)).toBe('plus')
  })

  it('goes back to the other when the one that shows leaves, as in the grid (T7, D-126)', () => {
    expect(shownAt(1819, tab('plus'), mouse('settings', 1000), mouse(null, 1700))).toBe('settings')
    expect(shownAt(1820, tab('plus'), mouse('settings', 1000), mouse(null, 1700))).toBe('plus')
    expect(shownAt(1700, mouse('settings', 0), tab('plus'), tab(null))).toBe('settings')
  })

  it('a press on one of them brings up neither (T3, T7)', () => {
    expect(shownAt(LATER, mouse('settings', 0), tab('pop out'), press('pop out'))).toBeNull()
  })
})

describe('a finger', () => {
  it('shows none, also when focus moves because of the tap (T8)', () => {
    // Its pointer is never reported as the mouse (canHover.ts). Some browsers show a ring after a tap.
    expect(shownAt(LATER, finger, press('rename'), clicked('rename'), press('rename'))).toBeNull()
    expect(shownAt(LATER, finger, tab('rename'))).toBeNull()
    expect(shownAt(LATER, finger, key, tab('rename'))).toBe('rename')
  })
})

// --- Which tooltips there are (W1) --------------------------------------------

const SRC = new URL('../', import.meta.url)
const read = (file: string): string => readFileSync(new URL(file, SRC), 'utf8')
const filesOf = (pattern: string): string[] =>
  globSync(pattern, { cwd: SRC })
    .map((file) => file.replaceAll('\\', '/'))
    .sort()

/** The components of both windows. */
const COMPONENTS = filesOf('**/*.tsx').filter((file) => !file.includes('.test.'))

/** What has a tooltip: its class written out whole, or chosen between two such, as the title's is. */
const HAS_TOOLTIP = /className=(?:"|\{\w+ \? '[^']*' : ')([^"']*)\s*\bhas-tooltip(?:"|'\})/g

describe('the tooltips of both windows (W1, D-180, D-189)', () => {
  // A new one, for what you can't see: one of the four kinds of D-180. Anything with words on it has none, whatever the prototype shows.
  it('are exactly these', () => {
    const triggers = COMPONENTS.flatMap((file) => [...read(file).matchAll(HAS_TOOLTIP)].map(([, name]) => `${file}: ${name.trim()}`))
    expect(triggers).toEqual([
      'pages/BareMenu.tsx: bare-menu-item bare-menu-preset', // A preset's name in distraction-free's menu, only while it is cut short (D-188).
      'pages/FinishedRow.tsx: finished-delete', // Only an icon: the trash can (D-194).
      'pages/HistoryPage.tsx: history-arrow', // The grid's two arrows, with where they go, or why they can't.
      'pages/NotesPaper.tsx: card-button card-notes', // Only an icon: Notes (D-189, D-194).
      'pages/PresetList.tsx: card-preset', // The preset's name on the card, only while it is cut short (D-195).
      'pages/PresetList.tsx: presets-back', // Only an icon: from one preset back to the list (D-195).
      'pages/PresetList.tsx: presets-delete', // Only an icon: the trash can (D-194).
      'pages/PresetRow.tsx: preset-pick', // A preset's name in a list, only while it is cut short (D-195).
      'pages/PresetRow.tsx: preset-change', // Only an icon: the pencil (D-195).
      'pages/TagOptions.tsx: tag-options-button', // Only an icon: the three dots.
      'pages/TagPicker.tsx: tag-picker-option', // A tag's name in the tag list, only while it is cut short (D-186).
      'pages/TagPicker.tsx: card-tag', // Only an icon, without a tag: Add a tag (D-194).
      'pages/TagPicker.tsx: row-tag', // The same in a finished session's row.
      'pages/TagTitle.tsx: page-title tag-title', // A name, only while it is cut short, and not with the cursor in it (B9).
      'pages/TimerPage.tsx: card-button card-secondary', // Only an icon: Stop, or Skip break (D-194).
      'popout/PopOutCard.tsx: popout-preset', // The preset's name in the pop-out, only while it is cut short (D-189).
      'popout/PopOutPapers.tsx: popout-pick', // A preset's name among those that slide out, only while it is cut short (D-189).
      'shell/Sidebar.tsx: sidebar-row', // A tag's name, only while it is cut short.
      'shell/Sidebar.tsx: sidebar-settings', // Only an icon: Settings.
      'shell/TopBar.tsx: top-button', // Only an icon: Pop out, or Close the pop-out.
      'shell/TopBar.tsx: top-button', // Only an icon: Distraction-free, or Show everything.
      'shell/TopBar.tsx: top-button', // Only an icon: opens the sidebar.
    ])
  })

  it('have no other way in: a tooltip without its button, a class put together, or the browser’s own', () => {
    // One tooltip for each of those above, though the tag's two places share theirs, and the grid's days, which have their own (D-126).
    const tooltips = COMPONENTS.flatMap((file) => [...read(file).matchAll(/className="(tooltip|[\w-]+-tooltip)[ "]/g)].map(([, name]) => `${file}: ${name}`)).filter((found) => !found.endsWith('has-tooltip'))
    expect(tooltips).toHaveLength(22)
    expect(tooltips.filter((found) => !found.endsWith(': tooltip'))).toEqual(['pages/HeatGrid.tsx: heat-tooltip'])
    for (const file of COMPONENTS) {
      const code = read(file)
      expect(code.match(/has-tooltip/g) ?? [], file).toHaveLength(code.match(HAS_TOOLTIP)?.length ?? 0)
      // On an HTML or SVG element. A component's own title is no tooltip.
      expect(code.match(/<[a-z][\w.]*\b[^<>]*\stitle=|<title\b/g), file).toBeNull()
    }
  })

  it('a name has one only while it is cut short: what followTooltips.ts looks for is on the name in its row', () => {
    expect(read('shell/followTooltips.ts')).toContain("querySelector('[data-may-be-cut]')")
    expect(COMPONENTS.filter((file) => read(file).includes('data-may-be-cut'))).toEqual(['components/TagNameField.tsx', 'pages/BareMenu.tsx', 'pages/PresetList.tsx', 'pages/PresetRow.tsx', 'pages/TagPicker.tsx', 'pages/TagTitle.tsx', 'popout/PopOutCard.tsx', 'popout/PopOutPapers.tsx', 'shell/Sidebar.tsx'])
    // The field a name is typed in has it only where it is told to: in the title, and not in New tag's.
    expect(COMPONENTS.filter((file) => /\bmayBeCut$/m.test(read(file)))).toEqual(['pages/TagTitle.tsx'])
  })

  it('show by these rules alone: no style shows one on hover or focus (T1)', () => {
    const rules = filesOf('**/*.css').flatMap((file) =>
      [...read(file).replace(/\/\*[\s\S]*?\*\//g, '').matchAll(/([^{}]+)\{[^{}]*\}/g)]
        .map(([, selector]) => selector.trim().replace(/\s+/g, ' '))
        .filter((selector) => /:(?:hover|focus)/.test(selector) && selector.includes('tooltip'))
        .map((selector) => `${file}: ${selector}`),
    )
    expect(rules).toEqual([])
  })
})
