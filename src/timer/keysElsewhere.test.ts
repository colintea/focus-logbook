import { describe, expect, it } from 'vitest'
import { DEEP_WORK, POMODORO_PRESET } from '../testing/presets.ts'
import { actAs, actElsewhere, actorNow } from './acting.ts'
import { type KeyElsewhereEvent, keyElsewhere, type KeyPress, type KeyTarget, keyTargetOf, type ShortcutEvent, shortcutFor, staysInMenu } from './shortcuts.ts'
import type { TimerView } from './timer.ts'
import { createTimerStore } from './timerStore.ts'

// Spec 6.8 and 14, "Keys on the other pages" (D-158, D-190), without a screen:
// slice R12's K1, K2 and K7 to K10. Which page is open makes no difference, so
// it isn't asked here; the shell asks only on a page other than Today. Where
// focus goes, and what is typed right after a key (K3 to K6), is for a browser.

const STATES: { readonly [name: string]: Pick<TimerView, 'mode' | 'status'> } = {
  'before a session': { mode: 'focus', status: 'idle' },
  running: { mode: 'focus', status: 'running' },
  paused: { mode: 'focus', status: 'paused' },
  'short break offered': { mode: 'short_break', status: 'idle' },
  'short break running': { mode: 'short_break', status: 'running' },
  'short break paused': { mode: 'short_break', status: 'paused' },
  'long break offered': { mode: 'long_break', status: 'idle' },
  'long break running': { mode: 'long_break', status: 'running' },
  'long break paused': { mode: 'long_break', status: 'paused' },
}
const STATE_NAMES = Object.keys(STATES)
const KEYS = [' ', 's', 'e', 't', 'n', 'd'] as const

const press = (key: string, more: Partial<KeyPress> = {}): KeyPress => ({ key, ctrlKey: false, metaKey: false, altKey: false, repeat: false, ...more })

interface Where {
  readonly target?: KeyTarget
  readonly shortcutsOn?: boolean
  readonly hasTimer?: boolean
}

const key = (state: string, name: string, { target = 'other', shortcutsOn = true, hasTimer = true }: Where = {}, more: Partial<KeyPress> = {}) =>
  keyElsewhere(press(name, more), { hasTimer, target, shortcutsOn, view: STATES[state] })

const does = (event: KeyElsewhereEvent) => ({ event, preventDefault: true })
const act = (action: 'start' | 'pause' | 'resume' | 'stop' | 'skip') => does({ type: 'act', action })
const opens = (what: 'presets' | 'tag_list' | 'notes') => does({ type: 'open_today', opens: what })
const IGNORED = { event: null, preventDefault: false }
/** Ignored, but Space mustn't scroll the page. */
const IGNORED_NO_SCROLL = { event: null, preventDefault: true }

describe('each key in each state of the timer (K1, K2)', () => {
  it.each([
    { state: 'before a session', space: act('start'), s: IGNORED, e: opens('presets'), t: opens('tag_list') },
    { state: 'running', space: act('pause'), s: act('stop'), e: IGNORED, t: opens('tag_list') },
    { state: 'paused', space: act('resume'), s: act('stop'), e: IGNORED, t: opens('tag_list') },
    { state: 'short break offered', space: act('start'), s: act('skip'), e: IGNORED, t: IGNORED },
    { state: 'short break running', space: act('pause'), s: act('skip'), e: IGNORED, t: IGNORED },
    { state: 'short break paused', space: act('resume'), s: act('skip'), e: IGNORED, t: IGNORED },
    { state: 'long break offered', space: act('start'), s: act('skip'), e: IGNORED, t: IGNORED },
    { state: 'long break running', space: act('pause'), s: act('skip'), e: IGNORED, t: IGNORED },
    { state: 'long break paused', space: act('resume'), s: act('skip'), e: IGNORED, t: IGNORED },
  ])('$state', ({ state, space, s, e, t }) => {
    expect({ space: key(state, ' '), s: key(state, 's'), e: key(state, 'e'), t: key(state, 't') }).toEqual({ space, s, e, t })
    // Also with Caps Lock on.
    expect({ s: key(state, 'S'), e: key(state, 'E'), t: key(state, 'T') }).toEqual({ s, e, t })
    for (const name of ['n', 'N']) {
      expect(key(state, name)).toEqual(opens('notes'))
    }
    for (const name of ['d', 'D']) {
      expect(key(state, name)).toEqual(does({ type: 'toggle_distraction_free' }))
    }
    for (const name of ['Escape', 'Enter', 'x', 'ArrowDown']) {
      expect(key(state, name), name).toEqual(IGNORED)
    }
  })

  it.each(STATE_NAMES)('%s: every key means what it means on Today with nothing open', (state) => {
    const same: { readonly [type in ShortcutEvent['type']]?: 'presets' | 'tag_list' | 'notes' } = { toggle_presets: 'presets', open_tag_picker: 'tag_list', toggle_notes: 'notes' }
    for (const target of ['other', 'space_control', 'field'] as const) {
      for (const name of [...KEYS, 'Escape']) {
        const onToday = shortcutFor(press(name), { target, presetsOpen: false, notesOpen: false, tagPickerOpen: false, distractionFree: false, shortcutsOn: true, view: STATES[state] })
        const open = onToday.event === null ? undefined : same[onToday.event.type]
        expect(key(state, name, { target }), `${name} on ${target}`).toEqual(open === undefined ? onToday : opens(open))
      }
    }
  })
})

describe('the guards (K7, K8)', () => {
  it.each(STATE_NAMES)('%s: nothing in a field, with Ctrl, Cmd or Alt, or from a key held down, which doesn’t scroll either', (state) => {
    for (const name of KEYS) {
      expect(key(state, name, { target: 'field' }), `${name} in a field`).toEqual(IGNORED)
      for (const more of [{ ctrlKey: true }, { metaKey: true }, { altKey: true }]) {
        expect(key(state, name, {}, more), `${name} with ${JSON.stringify(more)}`).toEqual(IGNORED)
      }
      expect(key(state, name, {}, { repeat: true }), `${name} held down`).toEqual(name === ' ' ? IGNORED_NO_SCROLL : IGNORED)
    }
  })

  it.each(STATE_NAMES)('%s: a tab without the timer hears no key, and Space scrolls there', (state) => {
    for (const target of ['other', 'space_control', 'field'] as const) {
      for (const name of KEYS) {
        expect(key(state, name, { hasTimer: false, target }), `${name} on ${target}`).toEqual(IGNORED)
      }
    }
  })

  it.each(STATE_NAMES)('%s: with the shortcuts off every key is the browser’s, and Space scrolls', (state) => {
    for (const target of ['other', 'space_control', 'field'] as const) {
      for (const name of KEYS) {
        expect(key(state, name, { shortcutsOn: false, target }), `${name} on ${target}`).toEqual(IGNORED)
      }
    }
  })

  const button = { tagName: 'BUTTON', type: 'button' }
  it.each([
    ['a button', button],
    ['a finished session’s open row, or a row of the list', { ...button, dataset: {} }],
    ['a switch', { ...button, role: 'switch', dataset: { keepsSpace: '' } }],
    ['an outlined switch', { ...button, role: 'switch', ariaDisabled: 'true', dataset: { keepsSpace: '' } }],
    ['an item of the menu on a tag’s page', { ...button, role: 'menuitem' }],
    ['an arrow of the grid', { ...button, dataset: { keepsSpace: '' } }],
    ['an arrow of the grid at its end', { ...button, ariaDisabled: 'true', dataset: { keepsSpace: '' } }],
  ])('Space on %s is that control’s: the timer does nothing and nothing is prevented', (_name, element) => {
    const target = keyTargetOf(element)
    for (const state of STATE_NAMES) {
      expect(key(state, ' ', { target })).toEqual(IGNORED)
      // The letters still work there.
      expect(key(state, 'n', { target })).toEqual(opens('notes'))
    }
  })

  it.each([
    ['a link', { tagName: 'A' }],
    ['a day of the grid', { tagName: 'DIV', role: 'gridcell' }],
    ['the page', { tagName: 'BODY' }],
    ['the title', { tagName: 'H1' }],
  ])('Space on %s is the timer’s', (_name, element) => {
    expect(key('before a session', ' ', { target: keyTargetOf(element) })).toEqual(act('start'))
    expect(key('running', ' ', { target: keyTargetOf(element) })).toEqual(act('pause'))
  })

  it('nothing in the title of a tag’s page or the New tag field', () => {
    expect(keyTargetOf({ tagName: 'INPUT', type: 'text' })).toBe('field')
  })
})

describe('the menu on a tag’s page (K9)', () => {
  it('keeps every key, D, Space and Esc too; not Ctrl+Z, or anything else with Ctrl, Cmd or Alt', () => {
    for (const name of [...KEYS, 'Escape', 'ArrowDown', 'Tab', 'Enter']) {
      expect(staysInMenu(press(name)), name).toBe(true)
    }
    for (const more of [{ ctrlKey: true }, { metaKey: true }, { altKey: true }]) {
      expect(staysInMenu(press('z', more)), JSON.stringify(more)).toBe(false)
    }
  })
})

describe('whose change it is (K10)', () => {
  const [page, popOut] = [{}, {}]

  function timer() {
    const clock = { now: Date.parse('2026-12-10T14:00:00Z') }
    const store = createTimerStore(() => ({ now: clock.now, timeZone: 'America/Toronto', newId: () => crypto.randomUUID() }))
    store.load(null, [POMODORO_PRESET, DEEP_WORK])
    const actors: (object | undefined)[] = []
    store.subscribe(() => actors.push(actorNow(store)))
    return { clock, store, actors }
  }

  it('Space and S on another page: each layout hears that it was the page’s, as it is made', () => {
    const { clock, store, actors } = timer()
    for (const action of ['start', 'pause', 'resume', 'stop'] as const) {
      clock.now += 5000
      actors.length = 0
      actElsewhere(store, page, { type: 'act', action })
      expect(actors.at(-1), action).toBe(page)
      expect(actorNow(store), action).toBeUndefined()
    }
    expect(store.getSnapshot().view).toMatchObject({ mode: 'focus', status: 'idle' })
  })

  it('S a moment after the end stops nothing: the end is the timer’s own, and the break is still on offer', () => {
    const { clock, store, actors } = timer()
    actElsewhere(store, page, { type: 'act', action: 'start' })
    clock.now += 25 * 60_000 + 100
    actors.length = 0
    actElsewhere(store, page, { type: 'act', action: 'stop' })
    expect(actors).toEqual([undefined])
    expect(store.getSnapshot().view).toMatchObject({ mode: 'short_break', status: 'idle' })
  })

  it('one change inside another is still part of the first, and the first is over even when it fails', () => {
    const { store, actors } = timer()
    actAs(store, popOut, () => {
      store.act('start')
      actAs(store, page, () => store.act('pause'))
      store.act('resume')
    })
    expect(actors).toEqual([popOut, page, popOut])
    expect(() =>
      actAs(store, page, () => {
        throw new Error('no')
      }),
    ).toThrow('no')
    expect(actorNow(store)).toBeUndefined()
  })

  it('each timer has its own', () => {
    const [one, other] = [timer(), timer()]
    actAs(one.store, page, () => expect(actorNow(other.store)).toBeUndefined())
  })
})
