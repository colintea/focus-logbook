import 'fake-indexeddb/auto'
import { IDBFactory } from 'fake-indexeddb'
import type { ReactElement, ReactNode } from 'react'
import { renderToString } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import { AlertsContext } from '../alerts/useAlerts.ts'
import { SessionLogContext } from '../storage/useSessionLog.ts'
import { FakeNotifier, FakePage, FakePlayer } from '../testing/alerts.ts'
import { openedTab } from '../testing/logHarness.ts'
import { startAlerter } from '../timer/alerter.ts'
import type { NotificationState } from '../timer/alerts.ts'
import { NOTIFICATION_HINTS, switchView } from '../timer/settingsPage.ts'
import { DEFAULT_SETTINGS } from '../timer/settings.ts'
import { keyTargetOf } from '../timer/shortcuts.ts'
import { NotificationsRow, SettingsPage, SettingSwitch } from './SettingsPage.tsx'

// The parts of Settings as they are rendered (P2 to P4, D-116, D-185). These
// tests run in Node without a DOM (D-69): the whole page is rendered in
// App.test.tsx, and presses, focus and the accessibility tree are checked in a
// headless browser.

const OFF = { ...DEFAULT_SETTINGS, chime: false }
const nothing = (): void => undefined
const render = (hasLine: boolean, inEffect = DEFAULT_SETTINGS): string => renderToString(<SettingSwitch name="chime" view={switchView('chime', inEffect, {}, hasLine)} onPress={nothing} />)

describe('a switch', () => {
  it('has its name, its state and its hint', () => {
    expect(render(false)).toBe('<button type="button" role="switch" class="settings-switch" aria-label="Chime" aria-checked="true" aria-describedby="setting-chime-hint" data-keeps-space=""></button>')
    expect(render(false, OFF)).toContain('aria-checked="false"')
  })

  it('that can’t be changed is the same element, with aria-disabled and the line in its description, and Tab still reaches it (P3)', () => {
    const html = render(true, OFF)
    expect(html).toBe('<button type="button" role="switch" class="settings-switch" aria-label="Chime" aria-checked="false" aria-describedby="setting-chime-hint settings-line" aria-disabled="true" data-keeps-space=""></button>')
    expect(html).not.toMatch(/\sdisabled=|tabindex/)
  })

  it('a press changes it, and does nothing on an outline', () => {
    const onPress = vi.fn()
    const pressOn = (hasLine: boolean): void => SettingSwitch({ name: 'chime', view: switchView('chime', OFF, {}, hasLine), onPress }).props.onClick?.()
    pressOn(true)
    expect(onPress).not.toHaveBeenCalled()
    pressOn(false)
    expect(onPress).toHaveBeenCalledExactlyOnceWith('chime')
  })

  it('keeps Space for itself both ways, so it never starts the timer (P3)', () => {
    for (const hasLine of [false, true]) {
      const { 'aria-disabled': ariaDisabled, 'data-keeps-space': keepsSpace, role } = SettingSwitch({ name: 'chime', view: switchView('chime', OFF, {}, hasLine), onPress: nothing }).props
      const element = { tagName: 'BUTTON', role, ariaDisabled: ariaDisabled === undefined ? null : String(ariaDisabled), dataset: { keepsSpace } }
      expect(keyTargetOf(element)).toBe('space_control')
    }
  })
})

describe('Notifications (P1, P2, P4)', () => {
  const row = (permission: NotificationState): string => renderToString(<NotificationsRow permission={permission} onTurnOn={nothing} />)

  it.each(['default', 'granted', 'denied', 'unsupported'] as const)('%s: its hint, and never a switch', (permission) => {
    expect(row(permission)).toContain(`<div class="settings-words">Notifications<p id="setting-notifications-hint" class="settings-hint">${NOTIFICATION_HINTS[permission].replaceAll("'", '&#x27;')}</p></div>`)
    expect(row(permission)).not.toContain('role="switch"')
  })

  it('Turn on is a button; "On" and "Blocked" are words that can hold focus but are no Tab stop', () => {
    expect(row('default')).toContain('<button type="button" class="settings-button settings-turn-on" aria-label="Turn on notifications" aria-describedby="setting-notifications-hint">Turn on</button>')
    expect(row('granted')).toMatch(/<span class="settings-state" data-state="on" tabindex="-1"><svg [^>]*aria-hidden="true".*<\/svg>On<\/span>/)
    expect(row('denied')).toContain('<span class="settings-state" data-state="blocked" tabindex="-1">Blocked</span>')
    expect(row('unsupported')).not.toMatch(/<button|<span/)
  })
})

describe('Turn on, and then the first Start (D-113; slice R10: T2)', () => {
  type Props = { readonly children?: ReactNode; readonly onTurnOn?: () => void }

  /** What a press on Turn on does, found in the page as it is drawn: these tests have no DOM to press it in. */
  function turnOnIn(node: ReactNode): (() => void) | undefined {
    if (Array.isArray(node)) {
      return node.map(turnOnIn).find((found) => found !== undefined)
    }
    if (typeof node !== 'object' || node === null || !('props' in node)) {
      return undefined
    }
    const { type, props } = node as ReactElement<Props>
    return type === NotificationsRow ? props.onTurnOn : turnOnIn(props.children)
  }

  /** A device that was never asked, with its Settings open. */
  async function neverAsked() {
    globalThis.indexedDB = new IDBFactory()
    const { log, timer } = await openedTab()
    const notifier = new FakeNotifier('default')
    const player = new FakePlayer()
    startAlerter({
      timer,
      chimeOn: () => true,
      notificationsAsked: () => log.getSnapshot().notificationsAsked,
      markNotificationsAsked: () => log.markNotificationsAsked(),
      popOutOpen: () => false,
      player,
      notifier,
      page: new FakePage(),
    })
    let press: (() => void) | undefined
    function Page(): ReactNode {
      const page = SettingsPage({ trouble: null, waits: false })
      press = turnOnIn(page)
      return page
    }
    renderToString(
      <SessionLogContext value={log}>
        <AlertsContext value={{ player, notifier }}>
          <Page />
        </AlertsContext>
      </SessionLogContext>,
    )
    return { timer, notifier, turnOn: () => press?.() }
  }

  it('counts as having asked: Start doesn’t ask again, also when the question was dismissed', async () => {
    const { timer, notifier, turnOn } = await neverAsked()
    notifier.answer = 'default'
    turnOn()
    expect(notifier.requests).toBe(1)
    await Promise.resolve()
    expect(notifier.permission()).toBe('default')
    timer.act('start')
    expect(notifier.requests).toBe(1)
  })

  it('without it, that Start asks', async () => {
    const { timer, notifier } = await neverAsked()
    timer.act('start')
    expect(notifier.requests).toBe(1)
  })
})
