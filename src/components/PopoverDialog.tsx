import { type KeyboardEvent, type ReactNode, useEffectEvent, useLayoutEffect, useRef } from 'react'
import './PopoverDialog.css'

/** What Tab moves between inside the popover, in page order. */
const TABBABLE = [
  'input:not([disabled]):not([type="hidden"])',
  'select:not([disabled])',
  'textarea:not([disabled])',
  'button:not([disabled])',
  'a[href]',
  '[tabindex]:not([tabindex="-1"])',
].join(', ')

/**
 * Swallows the click that ends a press outside the popover, so the press only
 * closes it: a click on Start doesn't start the timer, and a click on a link
 * doesn't follow it. Focus still moves where the press put it (D-77, D-78).
 * A press that ends without a click (a drag, a right click) leaves nothing
 * behind: the next press or key clears it.
 */
function swallowNextClick(): void {
  const swallow = (event: Event): void => {
    event.preventDefault()
    event.stopPropagation()
    clear()
  }
  const clear = (): void => {
    window.removeEventListener('click', swallow, true)
    window.removeEventListener('auxclick', swallow, true)
    window.removeEventListener('pointerdown', clear, true)
    window.removeEventListener('keydown', clear, true)
  }
  // Listeners added during this press's own pointerdown don't hear it.
  window.addEventListener('click', swallow, true)
  window.addEventListener('auxclick', swallow, true)
  window.addEventListener('pointerdown', clear, true)
  window.addEventListener('keydown', clear, true)
}

export interface PopoverDialogProps {
  /** For the button that opens it (aria-controls) and for the page's own checks. */
  readonly id: string
  /** The dialog's accessible name, such as "Focus length". */
  readonly label: string
  /** The page's own class: the element it opens next to (position-anchor) and anything else about its place. */
  readonly className: string
  readonly okLabel: string
  readonly cancelLabel: string
  /** OK, or Enter in a field. */
  readonly onOk: () => void
  /** Cancel, or Esc unless onEscape is given. */
  readonly onCancel: () => void
  /** A press outside the popover. The click it makes is swallowed, so it does nothing else. */
  readonly onDismiss: () => void
  /** The fields, above OK and Cancel. */
  readonly children: ReactNode
  /**
   * compact (the default): the time edit's small popover (D-80), named by
   * `label`, with OK before Cancel. wide: the preset editor's dialog (D-98),
   * with `label` as its visible title, 44 px controls, Cancel before OK, and
   * room for `actionsStart` and `question`.
   */
  readonly variant?: 'compact' | 'wide'
  /** Wide only: a control at the bottom left, on the buttons' row, such as Delete preset (D-92). */
  readonly actionsStart?: ReactNode
  /**
   * Wide only: a question asked inline, such as "Delete Deep work?", and the
   * buttons that answer it (D-92). While it shows it replaces the buttons'
   * row, and the rest of the popover can't be used: Tab moves between its
   * answers only (D-99). Null while no question is asked.
   */
  readonly question?: { readonly text: string; readonly answers: ReactNode } | null
  /** Esc, when it doesn't simply mean Cancel: Keep while the question shows (D-99). Defaults to onCancel. */
  readonly onEscape?: () => void
}

/**
 * A popover dialog with OK and Cancel (D-78): compact for the time edit
 * (D-80), wide for the preset editor (D-98). Built on the browser's own
 * popover: it is shown in the top layer, over the page, so nothing under it
 * moves. Logbook tokens only, no UI library.
 *
 * It behaves as a small dialog: Tab moves between its controls and stays
 * inside it, Enter in a field means OK, Esc means Cancel, and a press
 * outside closes it without doing anything else. The page renders it only
 * while it is open, and puts focus in it.
 */
export function PopoverDialog({
  id,
  label,
  className,
  okLabel,
  cancelLabel,
  onOk,
  onCancel,
  onDismiss,
  children,
  variant = 'compact',
  actionsStart,
  question,
  onEscape,
}: PopoverDialogProps) {
  const root = useRef<HTMLDivElement>(null)
  const dismiss = useEffectEvent(() => onDismiss())

  useLayoutEffect(() => {
    const element = root.current
    if (element === null) {
      return
    }
    // Before the first paint, so it never shows in the page's flow. Strict
    // mode runs this twice; taking it out of the page hides it again.
    if (!element.matches(':popover-open')) {
      element.showPopover()
    }
    const onPointerDown = (event: PointerEvent): void => {
      if (event.target instanceof Node && element.contains(event.target)) {
        return
      }
      swallowNextClick()
      dismiss()
    }
    window.addEventListener('pointerdown', onPointerDown, true)
    return () => window.removeEventListener('pointerdown', onPointerDown, true)
  }, [])

  /** Tab and Shift+Tab go round the popover's controls that can be used, and never leave it. */
  function keepTabInside(event: KeyboardEvent<HTMLDivElement>): void {
    const controls = [...event.currentTarget.querySelectorAll<HTMLElement>(TABBABLE)].filter(
      (control) => control.closest('[inert]') === null,
    )
    const first = controls.at(0)
    const last = controls.at(-1)
    if (first === undefined || last === undefined) {
      return
    }
    const index = controls.indexOf(document.activeElement as HTMLElement)
    let next: HTMLElement | null = null
    if (event.shiftKey && index <= 0) {
      next = last
    } else if (!event.shiftKey && (index === -1 || index === controls.length - 1)) {
      next = first
    }
    if (next !== null) {
      event.preventDefault()
      next.focus()
      // As when Tab reaches a field: its text is selected, so typing replaces it.
      if (next instanceof HTMLInputElement) {
        next.select()
      }
    }
  }

  function onKeyDown(event: KeyboardEvent<HTMLDivElement>): void {
    if (event.key === 'Escape') {
      event.preventDefault()
      event.stopPropagation()
      const escape = onEscape ?? onCancel
      escape()
    } else if (event.key === 'Enter' && event.target instanceof HTMLInputElement && !event.nativeEvent.isComposing) {
      // preventDefault: focus moves while Enter is still down, and the
      // browser would let Enter press the newly focused button too.
      event.preventDefault()
      event.stopPropagation()
      onOk()
    } else if (event.key === 'Tab') {
      keepTabInside(event)
    }
  }

  const ok = (
    <button key="ok" type="button" className="popover-button popover-ok" onClick={onOk}>
      {okLabel}
    </button>
  )
  const cancel = (
    <button key="cancel" type="button" className="popover-button popover-cancel" onClick={onCancel}>
      {cancelLabel}
    </button>
  )

  if (variant === 'compact') {
    return (
      <div
        ref={root}
        id={id}
        className={`popover-dialog ${className}`}
        popover="manual"
        role="dialog"
        aria-modal="true"
        aria-label={label}
        // A click on the popover's own text keeps focus inside it.
        tabIndex={-1}
        onKeyDown={onKeyDown}
      >
        {children}
        <div className="popover-actions">
          {ok}
          {cancel}
        </div>
      </div>
    )
  }

  const titleId = `${id}-title`
  const questionId = `${id}-question`
  return (
    <div
      ref={root}
      id={id}
      className={`popover-dialog ${className}`}
      data-variant="wide"
      popover="manual"
      role="dialog"
      aria-modal="true"
      aria-labelledby={titleId}
      // A click on the popover's own text keeps focus inside it.
      tabIndex={-1}
      onKeyDown={onKeyDown}
    >
      <h2 id={titleId} className="popover-title">
        {label}
      </h2>
      {/* While the question shows, the fields can't be used, focused or pressed. */}
      <div className="popover-body" inert={question != null}>
        {children}
      </div>
      {/* Keyed, so React replaces the row: reusing it would turn a focused answer into another button, focus and all. */}
      {question != null ? (
        <div key="question" className="popover-actions popover-question" role="group" aria-labelledby={questionId}>
          <p id={questionId} className="popover-question-text">
            {question.text}
          </p>
          {question.answers}
        </div>
      ) : (
        <div key="actions" className="popover-actions">
          {actionsStart !== undefined && actionsStart !== null && <div className="popover-actions-start">{actionsStart}</div>}
          {cancel}
          {ok}
        </div>
      )}
    </div>
  )
}
