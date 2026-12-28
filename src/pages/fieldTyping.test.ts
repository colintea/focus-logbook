import { describe, expect, it } from 'vitest'
import { POMODORO_PRESET } from '../testing/presets.ts'
import { noteOnCard } from '../timer/cardNote.ts'
import { type NameEdit, type NameEvent, nameStep, runNameStep } from '../timer/taskName.ts'
import { createTimerStore } from '../timer/timerStore.ts'
import { takeTaskName } from '../timer/typedText.ts'
import { keepToLimit, noteTyping } from './fieldTyping.ts'

// The fields of the main window and of the pop-out, on one timer (slice R11,
// C1, C3; D-189): what is typed in one is in the other after every letter, and
// a bullet goes into the field you type in. Each window is a page with an
// execCommand of its own, which types into whatever has focus in that page, as
// the browser's does: asking the wrong page would type into the other window.

/** A text field in a page, as a browser runs one: `typed` is a key press. */
class FakeField extends EventTarget {
  value = ''
  selectionStart = 0
  selectionEnd = 0
  readonly ownerDocument: FakePage

  constructor(page: FakePage) {
    super()
    this.ownerDocument = page
  }

  setSelectionRange(start: number, end: number): void {
    this.selectionStart = start
    this.selectionEnd = end
  }

  setRangeText(): void {
    throw new Error('execCommand did it')
  }

  /** What the browser does with text that is typed, or put in by execCommand. */
  insert(data: string | null, inputType: string): void {
    const asked = Object.assign(new Event('beforeinput', { cancelable: true }), { data, inputType, isComposing: false })
    if (!this.dispatchEvent(asked)) {
      return
    }
    const text = inputType === 'insertLineBreak' ? '\n' : (data ?? '')
    const { selectionStart, selectionEnd } = this
    this.value = this.value.slice(0, selectionStart) + text + this.value.slice(selectionEnd)
    this.setSelectionRange(selectionStart + text.length, selectionStart + text.length)
    this.dispatchEvent(Object.assign(new Event('input'), { data, inputType, isComposing: false }))
  }

  type(text: string): void {
    this.ownerDocument.activeElement = this
    for (const letter of text) {
      this.insert(letter === '\n' ? null : letter, letter === '\n' ? 'insertLineBreak' : 'insertText')
    }
  }
}

/** One window's document. */
class FakePage {
  activeElement: FakeField | null = null
  readonly defaultView = null
  /** What was typed with execCommand in this page. */
  readonly commands: string[] = []

  execCommand(command: string, _ui?: boolean, text = ''): boolean {
    this.commands.push(command === 'delete' ? 'delete' : text)
    this.activeElement?.insert(text, 'insertReplacementText')
    return true
  }
}

function twoWindows() {
  const clock = { now: Date.parse('2026-12-10T14:00:00Z') }
  const store = createTimerStore(() => ({ now: clock.now, timeZone: 'America/Toronto', newId: () => crypto.randomUUID() }))
  store.load(null, [POMODORO_PRESET])
  const [main, popOut] = [new FakePage(), new FakePage()]

  function note(page: FakePage): FakeField {
    const field = new FakeField(page)
    const typing = noteTyping(field as unknown as HTMLTextAreaElement, { now: () => noteOnCard(store.getSnapshot().state), write: (text) => store.setNote(text) })
    store.subscribe(typing.follow)
    return field
  }
  /** The name's field, as TimerScreen runs it: it shows what is typed while you are in it, and the name on the card otherwise. */
  function name(page: FakePage) {
    const field = new FakeField(page)
    let edit: NameEdit | null = null
    const send = (event: NameEvent): void => {
      const { state, view } = store.getSnapshot()
      const step = nameStep(edit, event, { name: state.taskName, mode: view.mode })
      ;({ edit } = step)
      runNameStep(store, step, { sessions: [], tags: [] })
      draw()
    }
    function draw(): void {
      field.value = edit?.text ?? store.getSnapshot().state.taskName
    }
    keepToLimit(field as unknown as HTMLInputElement, takeTaskName)
    field.addEventListener('input', () => send({ type: 'type', text: field.value }))
    store.subscribe(draw)
    return { field, enter: () => send({ type: 'focus' }), leave: () => send({ type: 'leave', focusMoved: false }) }
  }
  return { store, main, popOut, notes: [note(main), note(popOut)] as const, names: [name(main), name(popOut)] as const, says: () => noteOnCard(store.getSnapshot().state) }
}

describe('the note in both windows (C1, C3)', () => {
  it('typed in turn, every letter is in both, and the bullets go into the field you type in', () => {
    const { main, popOut, notes, says } = twoWindows()
    const [here, there] = notes
    // The cursor stays in each window's own field while you type in the other one.
    here.type('Plan\n- one')
    expect(main.commands).toEqual(['• '])
    for (const letter of '\ntwo\n') {
      there.setSelectionRange(there.value.length, there.value.length)
      there.type(letter)
      expect(here.value).toBe(there.value)
      expect(there.value).toBe(says())
    }
    expect(says()).toBe('Plan\n• one\n• two\n• ')
    // Two bullets there, and none of them asked of the main window's page.
    expect(popOut.commands).toEqual(['• ', '• '])
    expect(main.commands).toEqual(['• '])
    here.setSelectionRange(here.value.length, here.value.length)
    here.type('three')
    expect([here.value, there.value]).toEqual(['Plan\n• one\n• two\n• three', 'Plan\n• one\n• two\n• three'])
  })

  it('the cursor of the other field moves along with what is typed before it', () => {
    const { notes } = twoWindows()
    const [here, there] = notes
    here.type('one two')
    there.type('')
    there.setSelectionRange(there.value.length, there.value.length)
    here.setSelectionRange(0, 0)
    here.type('zero ')
    expect(there.value).toBe('zero one two')
    expect(there.selectionStart).toBe('zero one two'.length)
  })

  it('a paste that doesn’t fit is cut to its length by the page it is in', () => {
    const { main, popOut, notes, says } = twoWindows()
    const [here, there] = notes
    here.type('kept ')
    there.ownerDocument.activeElement = there
    there.setSelectionRange(there.value.length, there.value.length)
    there.insert('x'.repeat(5_001), 'insertFromPaste')
    expect(says()).toBe('kept ' + 'x'.repeat(4_995))
    expect(here.value).toBe(says())
    expect([main.commands.length, popOut.commands.length]).toEqual([0, 1])
  })
})

describe('the name in both windows (C1)', () => {
  it('typed in turn, it is the same in both after every letter, but for a space at its end that isn’t saved yet (D-174)', () => {
    const { store, names } = twoWindows()
    const [here, there] = names
    for (const [one, other, text] of [
      [here, there, 'Write'],
      [there, here, ' the copy'],
      [here, there, ' today'],
    ] as const) {
      one.enter()
      one.field.setSelectionRange(one.field.value.length, one.field.value.length)
      for (const letter of text) {
        one.field.type(letter)
        expect(other.field.value).toBe(one.field.value.trimEnd())
        expect(store.getSnapshot().state.taskName).toBe(one.field.value.trimEnd())
      }
      // The other window comes to the front.
      one.leave()
      expect(one.field.value).toBe(other.field.value)
    }
    expect(store.getSnapshot().state.taskName).toBe('Write the copy today')
  })
})
