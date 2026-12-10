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
