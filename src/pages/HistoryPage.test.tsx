import { renderToString } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { HISTORY_WORDS, historyHalf, historyNumbers } from '../stats/history.ts'
import { minutes, sessionOn } from '../testing/sessions.ts'
import type { SessionRecord } from '../timer/session.ts'
import { HistoryContent, type HistoryContentProps } from './HistoryPage.tsx'

// History as it renders (slice R7a), without a DOM (D-69): what each state
// shows and what a screen reader gets from the markup. The rules are tested in
// history.test.ts. Focus, what is read out after a press, the squares that
// stay the same element, and the sizes are checked in a headless browser.

/** Wednesday, December 23, 2026. */
const TODAY = '2026-12-23'

/** Friday 1h 40m, Monday 1h, today 25m, and one in the half year before. */
const SESSIONS: readonly SessionRecord[] = [
  sessionOn('2026-03-03', { focusedSeconds: minutes(50) }),
  sessionOn('2026-12-18', { focusedSeconds: minutes(100) }),
  sessionOn('2026-12-22', { focusedSeconds: minutes(60) }),
  sessionOn('2026-12-23', { focusedSeconds: minutes(25) }),
]

function shownOf(sessions: readonly SessionRecord[], today = TODAY, back = 0): NonNullable<HistoryContentProps['shown']> {
  const numbers = historyNumbers(sessions, today)
  if (numbers === null) {
    throw new Error('No sessions')
  }
  return { numbers, half: historyHalf(numbers, today, back) }
}

function render(props: Partial<HistoryContentProps> = {}): string {
  return renderToString(<HistoryContent isEmpty={false} shown={shownOf(SESSIONS)} onStep={() => undefined} spoken="" {...props} />)
    .replaceAll('<!-- -->', '')
    .replaceAll('&#x27;', "'")
}

/** What a screen reader gets as text: every text outside what is hidden from it. Enough for React's well-formed markup. */
function read(html: string): string {
  const hidden: boolean[] = []
  let text = ''
  for (const token of html.match(/<[^>]+>|[^<]+/g) ?? []) {
    if (token.startsWith('</')) {
      hidden.pop()
    } else if (token.startsWith('<')) {
      hidden.push(token.includes('aria-hidden="true"'))
    } else if (!hidden.includes(true)) {
      text += token
    }
  }
  return text
}
/** What the eye gets: without the words for screen readers. */
const seen = (html: string): string => html.replace(/<span class="visually-hidden">[^<]*<\/span>/g, '').replace(/<[^>]*>/g, '')
/** The markup of the first element with this class, up to its end tag. */
const partOf = (html: string, tag: string, className: string): string => new RegExp(`<${tag} class="${className}"[^>]*>.*?</${tag}>`).exec(html)?.[0] ?? ''

const LINE = <p className="the-line">the line</p>

describe('what each state shows (handoff 4.13, D-182)', () => {
  it('P2: before the first session ever, one line and nothing else', () => {
    const html = render({ isEmpty: true, shown: null })
    expect(seen(html)).toBe(`History${HISTORY_WORDS.empty}`)
    expect(html).toContain('<p class="page-say">Sessions of 15 minutes or more show up here.</p>')
  })

  it('P2: with a line about trouble, that line instead', () => {
    expect(seen(render({ isEmpty: true, shown: null, trouble: LINE, hasTrouble: true }))).toBe('Historythe line')
  })

  it("P3: while the sessions are loading or can't be read, only the title and the line", () => {
    expect(seen(render({ shown: null }))).toBe('History')
    expect(seen(render({ shown: null, trouble: LINE, hasTrouble: true }))).toBe('Historythe line')
  })

  it('P4: the line is under the title, above the sentence', () => {
    expect(render({ trouble: LINE, hasTrouble: true })).toMatch(/<\/header><p class="the-line">the line<\/p><div><p class="page-say"><strong>/)
  })

  it('S5: with a line about trouble the reminder goes, and the rest of the sentence stays', () => {
    const atRisk = shownOf([sessionOn('2026-12-21'), sessionOn('2026-12-22')])
    expect(seen(partOf(render({ shown: atRisk }), 'p', 'page-say'))).toBe('50m this week, and 2 days in a row. Focus today to keep it going.')
    expect(seen(partOf(render({ shown: atRisk, trouble: LINE, hasTrouble: true }), 'p', 'page-say'))).toBe('50m this week, and 2 days in a row.')
  })

  it("P7: the page ends at the year's line; after it there is only the status region", () => {
    expect(render()).toMatch(/is your longest streak\.<\/p><\/section><\/div><p class="visually-hidden" role="status"><\/p><\/div>$/)
  })
})

describe('the sentence and the last 7 days', () => {
  it('V1: the numbers in the sentence and the year’s line are seen short and heard in words', () => {
    const html = render()
    expect(seen(partOf(html, 'p', 'page-say'))).toBe('1h 25m this week, and 2 days in a row.')
    expect(read(partOf(html, 'p', 'page-say'))).toBe('1 hour 25 minutes this week, and 2 days in a row.')
    expect(seen(partOf(html, 'p', 'history-year'))).toBe('3h 55m in 4 sessions this year. 2 days is your longest streak.')
    expect(read(partOf(html, 'p', 'history-year'))).toBe('3 hours 55 minutes in 4 sessions this year. 2 days is your longest streak.')
  })

  it('V1: the bars are a list of seven days, each heard once with its time', () => {
    const list = partOf(render(), 'ol', 'history-bars')
    expect(list).toContain('aria-label="Last 7 days"')
    expect((list.match(/<li\b.*?<\/li>/g) ?? []).map(read)).toEqual([
      'Thursday, 0 minutes',
      'Friday, 1 hour 40 minutes',
      'Saturday, 0 minutes',
      'Sunday, 0 minutes',
      'Monday, 0 minutes',
      'Tuesday, 1 hour',
      'Today, 25 minutes',
    ])
    expect((list.match(/<li\b.*?<\/li>/g) ?? []).map(seen)).toEqual(['0mThu', '1h 40mFri', '0mSat', '0mSun', '0mMon', '1hTue', '25mToday'])
  })

  it('B2, V2: each bar has its height; a day with nothing is marked, and a time in two parts too', () => {
    const list = partOf(render(), 'ol', 'history-bars')
    expect([...list.matchAll(/class="history-bar" data-empty="(\w+)" style="height:(\d+)px"/g)].map(([, empty, height]) => [empty, height])).toEqual([
      ['true', '3'],
      ['false', '124'],
      ['true', '3'],
      ['true', '3'],
      ['true', '3'],
      ['false', '74'],
      ['false', '31'],
    ])
    expect([...list.matchAll(/data-parts="(\d)"/g)].map(([, parts]) => parts)).toEqual(['1', '2', '1', '1', '1', '1', '1'])
  })
})

describe('the grid', () => {
  const html = render()

  it('V3: one ARIA grid named by its heading, read-only, seven rows of 26, and one Tab stop, today', () => {
    expect(html).toContain('<h2 id="history-half-year" class="history-heading">July to December 2026</h2>')
    expect(html.match(/role="grid"/g)).toHaveLength(1)
    expect(html).toMatch(/<div role="grid" class="history-grid" aria-labelledby="history-half-year" aria-readonly="true">/)
    const rows = html.match(/<div role="row" class="heat-row">.*?(?=<div role="row"|<\/div><\/div><div class="heat-tooltip")/g) ?? []
    expect(rows).toHaveLength(7)
    expect(rows.map((row) => row.match(/role="gridcell"/g)?.length)).toEqual([26, 26, 26, 26, 26, 26, 26])
    expect(html.match(/tabindex="0"/g)).toHaveLength(1)
    expect(html).toContain('data-date="2026-12-23" data-level="1" aria-label="Wednesday, December 23, 2026, 25 minutes" tabindex="0"')
  })

  it("G4: a blank day has no name and can't be focused", () => {
    const blanks = html.match(/<div role="gridcell" class="heat-blank"[^>]*>/g) ?? []
    expect(blanks).toHaveLength(3)
    expect(blanks.every((tag) => !tag.includes('aria-label') && !tag.includes('tabindex'))).toBe(true)
  })

  it('G3: the months are over their weeks, for the eye only', () => {
    const months = /<div class="history-months" aria-hidden="true">(.*?)<\/div>/.exec(html)?.[1] ?? ''
    expect([...months.matchAll(/grid-column:(\d+)[^>]*>(\w+)</g)].map(([, column, month]) => [column, month])).toEqual([
      ['1', 'Jul'],
      ['5', 'Aug'],
      ['10', 'Sep'],
      ['14', 'Oct'],
      ['19', 'Nov'],
      ['23', 'Dec'],
    ])
  })

  it('an earlier half year has its last day as the Tab stop', () => {
    expect(render({ shown: shownOf(SESSIONS, TODAY, 1) })).toContain('aria-label="Saturday, June 27, 2026, no focus" tabindex="0"')
  })
})

describe('the arrows', () => {
  const buttons = (html: string): string[] => html.match(/<button\b.*?<\/button>/g) ?? []

  it('V5: are "Earlier" and "Later", described by their tooltip; a greyed one is aria-disabled, never disabled', () => {
    const [earlier, later] = buttons(render())
    expect(earlier).toContain('class="history-arrow has-tooltip" aria-label="Earlier" aria-describedby="history-earlier-tooltip"')
    expect(earlier).toContain('<span id="history-earlier-tooltip" class="tooltip tooltip-end" aria-hidden="true">January to June 2026</span>')
    expect(earlier).not.toContain('disabled')
    expect(later).toContain('aria-label="Later" aria-describedby="history-later-tooltip" aria-disabled="true"')
    expect(later).toContain('>This is the latest</span>')
    expect(later).not.toMatch(/\sdisabled=/)
    const [oldest, back] = buttons(render({ shown: shownOf(SESSIONS, TODAY, 1) }))
    expect(oldest).toContain('aria-disabled="true"')
    expect(oldest).toContain('>No earlier sessions</span>')
    expect(back).not.toContain('disabled')
    expect(back).toContain('>July to December 2026</span>')
  })

  it('keep Space, at their end too, so one press too many doesn’t start the timer (slice R12, K7)', () => {
    for (const html of [render(), render({ shown: shownOf(SESSIONS, TODAY, 1) })]) {
      expect(buttons(html).slice(0, 2).map((arrow) => arrow.includes(' data-keeps-space=""'))).toEqual([true, true])
    }
  })

  it('A2: with no session before the grid there are none', () => {
    expect(buttons(render({ shown: shownOf(SESSIONS.slice(1)) }))).toEqual([])
  })

  it('V6: only the status region is read out by itself, not the heading', () => {
    const html = render({ spoken: 'January to June 2026' })
    expect(html).not.toContain('aria-live')
    expect(html.match(/role="status"/g)).toHaveLength(1)
    expect(html).toContain('<p class="visually-hidden" role="status">January to June 2026</p>')
  })
})
