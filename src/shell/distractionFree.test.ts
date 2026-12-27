import 'fake-indexeddb/auto'
import { IDBFactory } from 'fake-indexeddb'
import { beforeEach, describe, expect, it } from 'vitest'
import { isOutOfDate, type TimerPagePhase, timerPagePhase } from '../storage/sessionLog.ts'
import { toronto } from '../testing/logHarness.ts'
import { type RowTab, RowTabs } from '../testing/rowTabs.ts'
import { focusComingBack, focusGoingIn, hasDistractionFree, iconWords, pageAfterUndo, spokenSwitch, stillOn, type SwitchedBy } from './distractionFree.ts'
import type { ShownPage } from './pages.ts'

// Spec 6.11 and 14, "Distraction-free" (D-188), without a screen: slice R10's
// checks I1, I3, U1, U2, P1, P4, P6 and P11. Its keys are in shortcuts.test.ts,
// when the buttons fade in fading.test.ts, the menu in presetPanel.test.ts and
// menuPlace.test.ts, and the screen itself in a browser.

const PAGES: readonly ShownPage['kind'][] = ['today', 'history', 'tag', 'settings', 'nothing_here', 'waiting', 'moved']

describe('when it is on (I1, I3)', () => {
  it.each<[TimerPagePhase, boolean]>([
    ['ready', true],
    ['loading', false],
    ['elsewhere', false],
    ['out_of_date', false],
    ['upgrading', false],
  ])('a tab whose timer is "%s" has it: %s', (phase, has) => {
    expect(hasDistractionFree(phase)).toBe(has)
    expect(stillOn('visit 1', 'visit 1', phase)).toBe(has ? 'visit 1' : null)
  })

  it('ends with any change of page, and coming back to that one doesn’t bring it back', () => {
    expect(stillOn('visit 1', 'visit 2', 'ready')).toBeNull()
    expect(stillOn(stillOn('visit 1', 'visit 2', 'ready'), 'visit 1', 'ready')).toBeNull()
  })
})

describe('two tabs, and one that is out of date (I1, I3)', () => {
  let tabs: RowTabs
  beforeEach(() => {
    globalThis.indexedDB = new IDBFactory()
    tabs = new RowTabs({ now: toronto('2026-12-10', '09:00') })
  })
  const phaseOf = ({ tab: { log, timer } }: RowTab): TimerPagePhase => timerPagePhase(log.getSnapshot(), timer.getSnapshot().loaded)

  it.each(['Today', 'History'])('Use here in the other tab while this one is distraction-free, from %s: it ends there, and stays off once the timer is back', async (visit) => {
    const here = await tabs.open()
    const other = await tabs.open()
    expect([phaseOf(here), phaseOf(other)]).toEqual(['ready', 'elsewhere'])
    here.tab.timer.act('start')
    let on = stillOn(visit, visit, phaseOf(here))
    expect(on).toBe(visit)
    expect(stillOn(visit, visit, phaseOf(other))).toBeNull()

    await tabs.useHere(other)
    on = stillOn(on, visit, phaseOf(here))
    expect(on).toBeNull()
    expect(hasDistractionFree(phaseOf(other))).toBe(true)

    await tabs.useHere(here)
    expect(phaseOf(here)).toBe('ready')
    expect(stillOn(on, visit, phaseOf(here))).toBeNull()
  })

  it('a tab with the timer keeps it once it is out of date', async () => {
    const here = await tabs.open()
    here.storage.close('newer_version')
    await tabs.settle()
    expect(isOutOfDate(here.tab.log.getSnapshot())).toBe(true)
    expect(stillOn('visit 1', 'visit 1', phaseOf(here))).toBe('visit 1')
  })
})

describe('the icon and what is read out (P1, P11)', () => {
  it('says what it does next, with the key in its tooltip only while there is one', () => {
    expect(iconWords(false, true)).toEqual({ name: 'Distraction-free', tooltip: 'Distraction-free (D)' })
    expect(iconWords(true, true)).toEqual({ name: 'Show everything', tooltip: 'Show everything (D)' })
    expect(iconWords(false, false)).toEqual({ name: 'Distraction-free', tooltip: 'Distraction-free' })
    expect(iconWords(true, false)).toEqual({ name: 'Show everything', tooltip: 'Show everything' })
  })

  it('D and Esc are read out, the icon isn’t: its own name says it', () => {
    expect([spokenSwitch(true, 'key'), spokenSwitch(false, 'key')]).toEqual(['Distraction-free on', 'Distraction-free off'])
    for (const by of ['pointer', 'icon_key'] as const) {
      expect([spokenSwitch(true, by), spokenSwitch(false, by)]).toEqual([null, null])
    }
  })
})

describe('keyboard focus (P4, P6)', () => {
  it.each<[SwitchedBy, 'section' | 'icon']>([
    ['key', 'section'],
    ['pointer', 'section'],
    ['icon_key', 'icon'],
  ])('going in by %s: the %s', (by, target) => {
    expect(focusGoingIn(by)).toBe(target)
  })

  it('coming back: what had it, if it can take it; else the main button on Today and the title elsewhere', () => {
    for (const by of ['key', 'pointer', 'ended'] as const) {
      for (const page of PAGES) {
        expect(focusComingBack(by, page, true)).toBe('had')
        expect(focusComingBack(by, page, false)).toBe(page === 'today' ? 'primary' : 'title')
      }
    }
  })

  it('the icon pressed with a key keeps it, whatever had it before', () => {
    for (const page of PAGES) {
      expect([focusComingBack('icon_key', page, true), focusComingBack('icon_key', page, false)]).toEqual(['icon', 'icon'])
    }
  })
})

describe('Undo (U1, U2)', () => {
  const CAME_BACK = [null, 'session', 'preset', { session: 'a' }, { tag: 'b' }] as const

  it('in distraction-free nothing goes anywhere, whatever comes back and whichever page is behind it', () => {
    for (const cameBack of CAME_BACK) {
      for (const page of PAGES) {
        expect(pageAfterUndo(cameBack, page, true)).toBeNull()
      }
    }
  })

  it('outside it a stopped session goes to Today, and a tag deleted from its page opens it again (D-152, D-186)', () => {
    expect(PAGES.map((page) => pageAfterUndo('session', page, false))).toEqual([null, ...PAGES.slice(1).map(() => 'today')])
    expect(PAGES.map((page) => pageAfterUndo({ tag: 'b' }, page, false))).toEqual(['tag', ...PAGES.slice(1).map(() => null)])
    for (const cameBack of [null, 'preset', { session: 'a' }] as const) {
      expect(PAGES.map((page) => pageAfterUndo(cameBack, page, false))).toEqual(PAGES.map(() => null))
    }
  })
})
