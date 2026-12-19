import { renderToString } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { DEFAULT_SETTINGS, type SettingName, SETTINGS_WORDS } from '../timer/settings.ts'
import {
  SETTINGS_PAGE_AT_REST,
  type SettingsLog,
  type SettingsPage,
  type SettingsPageEvent,
  settingsPageContext,
  settingsPageStep,
  settingsPageView,
} from '../timer/settingsPage.ts'
import { SettingRow } from './SettingsPage.tsx'

// One setting's row as the page renders it (D-116). These tests run in Node
// without a DOM (D-69); the whole page is rendered in App.test.tsx, and what
// a screen reader gets from the accessibility tree is checked in a headless
// browser. Here: the ids a switch's aria-describedby points at are on the
// page, in each case the view gives.

const READY: SettingsLog = { status: 'ready', settings: DEFAULT_SETTINGS, lastReadSettings: DEFAULT_SETTINGS, settingsPending: false }
const UNREADABLE: SettingsLog = { status: 'stepped_aside', settings: null, lastReadSettings: DEFAULT_SETTINGS, settingsPending: false }

/** The row for `name` after these events, rendered. */
function render(name: SettingName, events: readonly SettingsPageEvent[] = [], log: SettingsLog = READY): string {
  const context = settingsPageContext(log, 'default')
  const page = events.reduce<SettingsPage>((current, event) => settingsPageStep(current, event, context).page, SETTINGS_PAGE_AT_REST)
  const row = settingsPageView(page, context)
    .sections.flatMap((section) => section.rows)
    .find((candidate) => candidate.name === name)
  if (row?.kind !== 'switch') {
    throw new Error(`No row for ${name}.`)
  }
  return renderToString(<SettingRow row={row} dispatch={() => undefined} />)
}

/** The switch's opening tag. */
function switchTag(html: string): string {
  const match = html.match(/<button [^>]*role="switch"[^>]*>/)
  if (match === null) {
    throw new Error('No switch.')
  }
  return match[0]
}

/** Every id the switch's aria-describedby lists, in order. */
function describedBy(html: string): string[] {
  return switchTag(html).match(/aria-describedby="([^"]*)"/)?.[1].split(' ') ?? []
}

const toggle = (name: SettingName): SettingsPageEvent => ({ type: 'toggle', name })
const failed = (name: SettingName): SettingsPageEvent => ({ type: 'saved', name, result: { type: 'failed' } })

describe('what describes a setting’s switch (D-116)', () => {
  it('normally, its description only, which is in the row', () => {
    const html = render('chime')
    expect(describedBy(html)).toEqual(['setting-chime-description'])
    expect(html).toContain('<p id="setting-chime-description" class="settings-description">')
    expect(html).not.toContain('settings-message')
  })

  it('after a failed save, its description then the message, which is in the row with that id, hidden from the page’s reading order', () => {
    const html = render('keyboardShortcuts', [toggle('keyboardShortcuts'), failed('keyboardShortcuts')])
    expect(describedBy(html)).toEqual(['setting-keyboardShortcuts-description', 'setting-keyboardShortcuts-message'])
    expect(html).toContain(`<p id="setting-keyboardShortcuts-message" class="settings-message" aria-hidden="true">${SETTINGS_WORDS.saveFailed.replace("'", '&#x27;')}</p>`)
  })

  it('at the next press the message goes, from the row and from the description', () => {
    const html = render('chime', [toggle('chime'), failed('chime'), toggle('chime')])
    expect(describedBy(html)).toEqual(['setting-chime-description'])
    expect(html).not.toContain('setting-chime-message')
  })

  it('greyed: its description then the page’s read-only notice (rendered by the page, App.test.tsx); the tooltip stays hidden and undescribed', () => {
    const html = render('chime', [], UNREADABLE)
    expect(describedBy(html)).toEqual(['setting-chime-description', 'settings-unreadable-notice'])
    expect(switchTag(html)).toContain('aria-disabled="true"')
    expect(html).toMatch(/<span class="tooltip tooltip-end" aria-hidden="true">/)
    expect(html).not.toMatch(/<span id="[^"]*" class="tooltip/)
  })
})
