import { globSync, readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

// What the mouse shows (slice R16; handoff 3.3, D-197): the buttons with only a
// symbol get a stronger, larger symbol and no box, a box means open or "you're
// here", and the text cursor is only over what you can type in. Read from the
// stylesheets and the components, so a new button can't be left out. How it
// looks, that nothing moves and what the cursor is over every element is
// checked in a browser. S1 to C4 are the checks of the brief.

const SRC = new URL('../', import.meta.url)
const filesOf = (pattern: string): string[] => globSync(pattern, { cwd: SRC }).map((file) => file.replaceAll('\\', '/')).sort()
const read = (file: string): string => readFileSync(new URL(file, SRC), 'utf8').replaceAll('\r\n', '\n')
const withoutComments = (css: string): string => css.replace(/\/\*[\s\S]*?\*\//g, '')

interface Rule {
  readonly file: string
  readonly selector: string
  readonly body: string
}

/** Every innermost rule of every stylesheet. */
const RULES: readonly Rule[] = filesOf('**/*.css').flatMap((file) =>
  [...withoutComments(read(file)).matchAll(/([^{};]+)\{([^{}]*)\}/g)].map(([, selector, body]) => ({ file, selector: selector.trim().replace(/\s+/g, ' '), body: body.trim().replace(/\s+/g, ' ') })),
)
const nameOf = ({ file, selector }: Rule): string => `${file}: ${selector}`

const BUTTONS = [
  'top-button',
  'sidebar-settings',
  'card-notes',
  'card-secondary',
  'finished-delete',
  'preset-change',
  'presets-back',
  'presets-delete',
  'presets-step-button',
  'history-arrow',
  'tag-options-button',
]

const SHARED = withoutComments(read('styles/symbols.css'))
/** The shared rule: its list, and everything inside it. */
const [, list = '', shared = ''] = /\n:is\(([^()]*)\) \{\n([\s\S]*?)\n\}/.exec(SHARED) ?? []
const block = (start: string): string => shared.split('\n  }').find((part) => part.includes(start)) ?? ''

/** The part of a selector that says what it is for: after its last space, `>`, `+` or `~` outside brackets. */
const subjectOf = (selector: string): string => selector.replace(/^.*[\s>+~](?![^()]*\))/, '')
/** One selector for each in a list of them. */
const each = (selector: string): string[] => selector.split(/,(?![^()]*\))/).map((one) => one.trim())
/** The rules for one of these buttons itself, and not for what is in it or before or after it. */
const ownRules = RULES.filter(({ selector }) => each(selector).some((one) => !one.includes('::') && BUTTONS.some((name) => new RegExp(`\\.${name}(?![\\w-])`).test(subjectOf(one)))))

/** Every button and link that has nothing but symbols in it: its first class that isn't shared with others. */
const symbolButtons = filesOf('**/*.tsx')
  .filter((file) => !file.includes('.test.'))
  .flatMap((file) => [...read(file).matchAll(/<(button|Link|a)\b(?:(?!<\/\1>|<\1\b)[\s\S])*<\/\1>/g)].map(([element]) => element))
  .map((element) => element.replace(/\{\/\*[\s\S]*?\*\/\}/g, '').replace(/<span [^>]*className="tooltip[^>]*>[\s\S]*?<\/span>/g, '').replace(/<\/\w+>$/, ''))
  .filter((element) => />\s*(?:<\w+Icon\b[^<>]*\/>|\{[^{}<>]*\? <\w+Icon\b[^<>]*\/> : <\w+Icon\b[^<>]*\/>\})\s*$/.test(element.replaceAll('=>', '')))
  .map((element) => /className="([^"]*)"/.exec(element)?.[1].split(' ').filter((name) => name !== 'has-tooltip' && name !== 'card-button')[0])

describe('pointing at a symbol (S1)', () => {
  it('the shared rule is for the eleven kinds of button with only a symbol', () => {
    expect(list.split(',').map((one) => one.trim())).toEqual(BUTTONS.map((name) => `.${name}`))
  })

  it('and those are all there are: a new one has to be in it', () => {
    // Three at the top, and one of each of the others.
    expect(symbolButtons).toHaveLength(13)
    expect([...new Set(symbolButtons)].sort()).toEqual([...BUTTONS].sort())
  })

  it('the symbol turns to the color of the text and grows by a tenth, in 0.15 seconds', () => {
    expect(shared).toContain('--symbol: var(--color-text-secondary);')
    expect(shared).toContain('color: color-mix(in srgb, var(--color-text) calc(var(--pointed) * 100%), var(--symbol));')
    expect(shared).toContain('transition: --pointed 0.15s;')
    expect(shared).toMatch(/& > svg \{\s*transform: scale\(calc\(1 \+ var\(--pointed\) \* 0\.1\)\);/)
    expect(SHARED).toMatch(/@property --pointed \{\s*syntax: '<number>';\s*inherits: true;\s*initial-value: 0;\s*\}/)
  })

  it('none of them gets a background, pointed at or not', () => {
    expect(ownRules.length).toBeGreaterThan(BUTTONS.length)
    expect(ownRules.filter(({ body }) => /background(?:-color|-image)?:(?! transparent;)/.test(body)).map(nameOf)).toEqual([])
    // Nor a box behind it that only shows while the mouse is there.
    expect(RULES.filter(({ selector }) => /:hover[^,]*::(?:before|after)/.test(selector)).map(nameOf)).toEqual([])
  })

  it('no other rule gives one a color or a transition that leaves this out', () => {
    expect(ownRules.filter(({ body }) => /(?:^|[; ])color:/.test(body)).map(nameOf)).toEqual([])
    const transitions = RULES.filter((rule) => /transition:/.test(rule.body) && (ownRules.includes(rule) || rule.selector.endsWith('[data-fades]')))
    expect(transitions.filter(({ file }) => file !== 'styles/symbols.css').map(({ file }) => file)).toEqual(expect.arrayContaining(['pages/PresetRow.css', 'shell/bare.css']))
    expect(transitions.filter(({ body }) => !/--pointed 0\.15s/.test(body)).map(nameOf)).toEqual([])
  })

  it('the blue note icon turns the stronger blue (S3)', () => {
    const blue = RULES.filter(({ selector }) => selector.endsWith('> .card-notes-icon'))
    expect(blue.map(({ selector, body }) => [selector, body])).toEqual([
      [".card-notes[data-written='true'] > .card-notes-icon", 'color: color-mix(in srgb, var(--color-accent-strong) calc(var(--pointed) * 100%), var(--color-accent));'],
    ])
  })

  it('grows only without reduced motion, and answers only a mouse, and not when greyed out (S5)', () => {
    expect(block('@media (prefers-reduced-motion: no-preference)')).toContain('transform: scale(')
    expect(shared.match(/transform|scale:/g)).toHaveLength(1)
    expect(block('@media (hover: hover)')).toMatch(/&:not\(\[aria-disabled='true'\]\):hover \{\s*--pointed: 1;/)
    expect(RULES.filter(({ body }) => /--pointed: /.test(body)).map(nameOf)).toEqual(["styles/symbols.css: &:not([aria-disabled='true']):hover"])
  })
})

describe('a box behind a symbol (S4)', () => {
  const BOX = ":is(.top-button, .card-notes, .tag-options-button)[aria-expanded='true']::before, .top-button[data-open='true']::before, .sidebar-settings[aria-current='page']::before"

  it('is there only while what it opens is open, or on its page: 32 by 32 px, or 28 in the pop-out, radius 8', () => {
    const boxes = RULES.filter(({ file, body }) => file === 'styles/symbols.css' && body.includes('background'))
    expect(boxes.map(({ selector }) => selector)).toEqual([BOX])
    expect(boxes[0].body).toBe("position: absolute; inset: calc((100% - var(--symbol-box, 2rem)) / 2); border-radius: 8px; background-color: var(--color-hover); content: '';")
    expect(RULES.filter(({ body }) => body.includes('--symbol-box: ')).map((rule) => [nameOf(rule), /--symbol-box: ([^;]*)/.exec(rule.body)?.[1]])).toEqual([['popout/PopOut.css: .popout .card-notes, .popout .card-secondary', '1.75rem']])
  })

  it('has its button to lie in, and leaves the ::after of Settings to its mark in high-contrast colors (S7, S8)', () => {
    for (const name of ['top-button', 'card-notes', 'tag-options-button', 'sidebar-settings']) {
      expect(ownRules.some(({ selector, body }) => each(selector).includes(`.${name}`) && body.includes('position: relative;')), name).toBe(true)
      expect(RULES.filter(({ file, selector }) => file !== 'styles/symbols.css' && new RegExp(`\\.${name}[^ ]*::before`).test(selector)).map(nameOf), name).toEqual([])
    }
    // The pencil has its own place in the row, which the shared rule mustn't take.
    expect(shared.replace(/& > svg \{[^}]*\}/g, '')).not.toContain('position:')
    expect(ownRules.find(({ selector }) => selector === '.preset-change')?.body).toMatch(/^position: absolute; top: calc\(\(100% - 36px\) \/ 2\); right: 2px;/)
  })
})

describe('the text cursor (C1, C2, C4)', () => {
  it('is the normal one over the page, in the app and in the pop-out', () => {
    expect(RULES.find(({ file, selector }) => file === 'styles/global.css' && selector === 'body')?.body).toContain('cursor: default;')
    expect(RULES.filter(({ selector, body }) => /(?:^|[\s,])(?:html|:root|body|\.popout-body|\.popout|\.app)$/.test(selector) && /cursor: (?!default)/.test(body)).map(nameOf)).toEqual([])
  })

  it('is set only on fields: the browser does the rest of them by itself', () => {
    // New tag's field, drawn as a row, and a preset's number with its unit: a press anywhere on them goes into the field.
    expect(RULES.filter(({ body }) => /cursor: (?:text|auto|vertical-text)/.test(body)).map(nameOf)).toEqual(['pages/PresetList.css: .presets-value', 'shell/Sidebar.css: .sidebar-field'])
  })

  it('no field has another one', () => {
    const fields = RULES.filter(({ selector }) => each(selector).some((one) => /(?:textarea|input|-field-name|\.card-name|\.tag-title-name|\.tag-picker-field|\.presets-field)$/.test(one)))
    expect(fields.length).toBeGreaterThan(5)
    expect(fields.filter(({ body }) => body.includes('cursor:')).map(nameOf)).toEqual([])
  })

  it('text can still be selected: only a preset’s row, which is dragged, says otherwise (C3)', () => {
    expect(RULES.filter(({ body }) => /(?:^|[; ])user-select: none/.test(body)).map(nameOf)).toEqual(['pages/PresetList.css: .presets-rows > .preset-row'])
  })
})
