import { renderToString } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import type { NotificationState } from '../timer/alerts.ts'
import { NOTIFICATION_HINTS, switchView } from '../timer/settingsPage.ts'
import { DEFAULT_SETTINGS } from '../timer/settings.ts'
import { keyTargetOf } from '../timer/shortcuts.ts'
import { NotificationsRow, SettingSwitch } from './SettingsPage.tsx'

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
