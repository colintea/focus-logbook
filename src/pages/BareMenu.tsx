import { type FocusEvent, type MouseEvent, type Ref, type RefObject, useEffect, useEffectEvent, useLayoutEffect } from 'react'
import { StepIcon } from '../components/icons.tsx'
import { type ListView, type OnceEdit, PRESET_LIST_WORDS, type PresetsEvent } from '../timer/presetList.ts'
import { OnceRow } from './JustOnce.tsx'
import { menuPlace } from './menuPlace.ts'
import { PresetRow } from './PresetRow.tsx'
import { moveOverRows } from './presetRows.ts'
import './BareMenu.css'

/** The menu's id, for the clock's aria-controls. */
export const BARE_MENU_ID = 'bare-menu'

export interface BareMenuProps {
  /** The menu, for focus on the preset in use. */
  readonly ref: RefObject<HTMLDivElement | null>
  /** "Just this once", which is in it whatever else is. */
  readonly once: OnceEdit
  /** The presets, or null on a break and while they can't be read. */
  readonly view: ListView | null
  /** They can't be read: their one line takes their place (D-177). */
  readonly isUnread: boolean
  readonly field: Ref<HTMLInputElement>
  /** A press on the clock isn't one beside the menu: it closes it by itself. */
  readonly clock: RefObject<HTMLButtonElement | null>
  readonly onEvent: (event: PresetsEvent) => void
  readonly onPressBeside: () => void
  /** A pencil, with its preset, or New preset: null. Both leave distraction-free for the Focus page. */
  readonly onPresets: (change: string | null) => void
}

/**
 * The menu under the clock in distraction-free (handoff 4.9, spec 6.11;
 * D-188, D-195): the rows of the list on the card with their pencils, "Just
 * this once" and New preset; on a break only "Just this once". Rows don't move
 * here. Display only (D-69): its rules are in presetList.ts, and
 * where it opens in menuPlace.ts.
 *
 * Like the box on the card it is in the browser's top layer, and a press beside
 * it keeps the length, closes it, and does what it is on.
 */
export function BareMenu({ ref: root, once, view, isUnread, field, clock, onEvent, onPressBeside, onPresets }: BareMenuProps) {
  const count = view?.rows.length ?? 0

  // Before the first paint and before focus moves into it, so it shows once, in its place, scrolled to the preset in use.
  useLayoutEffect(() => {
    const menu = root.current
    if (menu === null) {
      return undefined
    }
    if (!menu.matches(':popover-open')) {
      menu.showPopover()
    }
    const place = (): void => {
      const barBottom = clock.current?.parentElement?.getBoundingClientRect().bottom ?? 0
      const { top, maxHeight } = menuPlace({ barBottom, height: menu.scrollHeight, windowHeight: window.innerHeight })
      menu.style.top = `${top}px`
      menu.style.maxHeight = `${maxHeight}px`
    }
    place()
    const listening = new AbortController()
    window.addEventListener('resize', place, { signal: listening.signal })
    window.addEventListener('scroll', place, { signal: listening.signal })
    return () => listening.abort()
  }, [root, clock, count])

  // Not only when focus leaves it: on an iPhone a tap beside a field leaves the cursor in it.
  const onPress = useEffectEvent(({ target }: PointerEvent) => {
    if (target instanceof Node && root.current?.contains(target) !== true && clock.current?.contains(target) !== true) {
      onPressBeside()
    }
  })
  useEffect(() => {
    const listener = (event: PointerEvent): void => onPress(event)
    window.addEventListener('pointerdown', listener, true)
    return () => window.removeEventListener('pointerdown', listener, true)
  }, [])

  function onBlur({ target, relatedTarget }: FocusEvent<HTMLDivElement>): void {
    // Tab went past its ends. Not when another window comes to the front, with focus still on its own.
    if (document.activeElement !== target && relatedTarget instanceof Node && root.current?.contains(relatedTarget) !== true) {
      onEvent({ type: 'once_leave' })
    }
  }

  // A press between its rows takes focus nowhere.
  function keepFocus(event: MouseEvent<HTMLDivElement>): void {
    if (!(event.target instanceof Element && event.target.closest('button, input') !== null)) {
      event.preventDefault()
    }
  }

  return (
    <div
      ref={root}
      id={BARE_MENU_ID}
      className="bare-menu"
      popover="manual"
      role="dialog"
      aria-label={once.mode === 'focus' ? PRESET_LIST_WORDS.names : PRESET_LIST_WORDS.justOnce}
      data-timer-control=""
      data-preset-control=""
      onKeyDown={(event) => moveOverRows(root.current, event)}
      onBlur={onBlur}
      onMouseDown={keepFocus}
    >
      {isUnread && <p className="bare-menu-unread">{PRESET_LIST_WORDS.unread}</p>}
      {view !== null && (
        <div role="group" aria-label={PRESET_LIST_WORDS.names}>
          {view.rows.map((row) => (
            <PresetRow key={row.id} row={row} onPick={() => onEvent({ type: 'menu_pick', presetId: row.id })} onChange={() => onPresets(row.id)} />
          ))}
        </div>
      )}
      <div className="bare-menu-once" data-alone={once.mode !== 'focus'}>
        <OnceRow mode={once.mode} text={once.text} field={field} onEvent={onEvent} onLeave={() => onEvent({ type: 'finish' })} />
      </div>
      {view?.canAdd === true && (
        <button type="button" className="bare-menu-add" onClick={() => onPresets(null)}>
          <StepIcon sign="plus" />
          {PRESET_LIST_WORDS.add}
        </button>
      )}
    </div>
  )
}
