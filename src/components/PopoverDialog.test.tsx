import type { ReactNode } from 'react'
import { renderToString } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { PopoverDialog } from './PopoverDialog.tsx'

// D-78: the popover shell is a small, named dialog on the browser's own
// popover. How it behaves in a browser (top layer, Tab, Esc, Enter, a click
// outside) is checked with real key and mouse events in a headless browser,
// since these tests run in Node without a DOM (D-69).

describe('PopoverDialog', () => {
  const html = renderToString(
    <PopoverDialog
      id="timer-edit"
      label="Focus length"
      className="timer-edit-popover"
      okLabel="OK"
      cancelLabel="Cancel"
      onOk={() => undefined}
      onCancel={() => undefined}
      onDismiss={() => undefined}
    >
      <input id="timer-edit-field" />
    </PopoverDialog>,
  )

  it('is a named dialog in a manual browser popover, so the page decides when it closes', () => {
    expect(html).toMatch(
      /^<div id="timer-edit" class="popover-dialog timer-edit-popover" popover="manual" role="dialog" aria-modal="true" aria-label="Focus length" tabindex="-1">/,
    )
  })

  it('puts its fields first, then OK, then Cancel: the order Tab goes round', () => {
    const field = html.indexOf('<input id="timer-edit-field"')
    const ok = html.indexOf('<button type="button" class="popover-button popover-ok">OK</button>')
    const cancel = html.indexOf('<button type="button" class="popover-button popover-cancel">Cancel</button>')
    expect(field).toBeGreaterThan(0)
    expect(ok).toBeGreaterThan(field)
    expect(cancel).toBeGreaterThan(ok)
  })
})

// D-98: the wide variant, for the preset editor. The compact markup above is
// unchanged by it.
describe('PopoverDialog, wide', () => {
  function wide(question: { text: string; answers: ReactNode } | null) {
    return renderToString(
      <PopoverDialog
        id="preset-editor"
        label="Edit preset"
        className="preset-editor"
        variant="wide"
        okLabel="Save preset"
        cancelLabel="Cancel"
        onOk={() => undefined}
        onCancel={() => undefined}
        onDismiss={() => undefined}
        actionsStart={<button type="button">Delete preset</button>}
        question={question}
      >
        <input id="preset-field-name" />
      </PopoverDialog>,
    )
  }

  it('is named by its visible title, and puts the left-hand control, then Cancel, then OK after the fields', () => {
    const html = wide(null)
    expect(html).toMatch(
      /^<div id="preset-editor" class="popover-dialog preset-editor" data-variant="wide" popover="manual" role="dialog" aria-modal="true" aria-labelledby="preset-editor-title" tabindex="-1"><h2 id="preset-editor-title" class="popover-title">Edit preset<\/h2><div class="popover-body"><input id="preset-field-name"\/><\/div>/,
    )
    const start = html.indexOf('>Delete preset<')
    const cancel = html.indexOf('<button type="button" class="popover-button popover-cancel">Cancel</button>')
    const ok = html.indexOf('<button type="button" class="popover-button popover-ok">Save preset</button>')
    expect(start).toBeGreaterThan(0)
    expect(cancel).toBeGreaterThan(start)
    expect(ok).toBeGreaterThan(cancel)
  })

  it('a question replaces the buttons, named by its text, and makes the rest inert', () => {
    const html = wide({ text: 'Delete Deep work?', answers: <button type="button">Keep</button> })
    expect(html).toContain('<div class="popover-body" inert=""><input id="preset-field-name"/></div>')
    expect(html).toContain(
      '<div class="popover-actions popover-question" role="group" aria-labelledby="preset-editor-question"><p id="preset-editor-question" class="popover-question-text">Delete Deep work?</p><button type="button">Keep</button></div>',
    )
    expect(html).not.toContain('Cancel')
    expect(html).not.toContain('Save preset')
    expect(html).not.toContain('Delete preset')
  })
})
