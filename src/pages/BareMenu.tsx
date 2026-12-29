import { type FocusEvent, type KeyboardEvent, type MouseEvent, type Ref, type RefObject, useEffect, useEffectEvent, useLayoutEffect, useRef } from 'react'
import { StepIcon, TickIcon } from '../components/icons.tsx'
import { type MenuView, nextInMenu, type OnceEdit, PRESET_LIST_WORDS, type PresetsEvent } from '../timer/presetList.ts'
import { OnceRow } from './JustOnce.tsx'
import { menuPlace } from './menuPlace.ts'
import './BareMenu.css'

/** The menu's id, for the clock's aria-controls. */
export const BARE_MENU_ID = 'bare-menu'

const PRESET = '.bare-menu-preset'

export interface BareMenuProps {
  /** "Just this once", which is in it whatever else is. */
  readonly once: OnceEdit
  /** The presets, or null on a break and while they can't be read. */
  readonly view: MenuView | null
  /** They can't be read: their one line takes their place (D-177). */
  readonly isUnread: boolean
  readonly field: Ref<HTMLInputElement>
  readonly presetInUse: Ref<HTMLButtonElement>
  /** A press on the clock isn't one beside the menu: it closes it by itself. */
  readonly clock: RefObject<HTMLButtonElement | null>
  readonly onEvent: (event: PresetsEvent) => void
  readonly onPressBeside: () => void
  readonly onPresets: (add: boolean) => void
}

/** The preset's name, its lengths, and a check on the one in use. A name that is cut short has a tooltip. */
function PresetItem({ ref, preset, onPick }: { readonly ref?: Ref<HTMLButtonElement>; readonly preset: MenuView['presets'][number]; readonly onPick: () => void }) {
  return (
    <button ref={ref} type="button" className="bare-menu-item bare-menu-preset has-tooltip" aria-pressed={preset.checked} onClick={onPick}>
      <span className="bare-menu-check">{preset.checked && <TickIcon />}</span>
      <span className="bare-menu-name" data-may-be-cut="">
        {preset.name}
      </span>
      <span className="bare-menu-lengths">{preset.lengths}</span>
      <span className="tooltip bare-menu-tooltip" aria-hidden="true">
        {preset.name}
      </span>
    </button>
  )
}

/**
 * The menu under the clock in distraction-free (handoff 4.9, spec 6.11;
 * D-188): the presets, "Just this once", New preset and Edit; on a break only
 * "Just this once". Display only (D-69): its rules are in presetList.ts, and
 * where it opens in menuPlace.ts.
 *
 * Like the box on the card it is in the browser's top layer, and a press beside
 * it keeps the length, closes it, and does what it is on.
 */
export function BareMenu({ once, view, isUnread, field, presetInUse, clock, onEvent, onPressBeside, onPresets }: BareMenuProps) {
  const root = useRef<HTMLDivElement>(null)
  const count = view?.presets.length ?? 0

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
  }, [clock, count])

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

  function onKeyDown(event: KeyboardEvent<HTMLDivElement>): void {
    const presets = [...(root.current?.querySelectorAll<HTMLElement>(PRESET) ?? [])]
    const at = presets.findIndex((preset) => preset === event.target)
    if (at !== -1 && (event.key === 'ArrowDown' || event.key === 'ArrowUp')) {
      event.preventDefault()
      presets[nextInMenu(at, event.key === 'ArrowDown' ? 1 : -1, presets.length)].focus()
    }
  }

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
      onKeyDown={onKeyDown}
      onBlur={onBlur}
      onMouseDown={keepFocus}
    >
      {isUnread && <p className="bare-menu-unread">{PRESET_LIST_WORDS.unread}</p>}
      {view?.presets.map((preset) => (
        <PresetItem key={preset.id} ref={preset.inUse ? presetInUse : undefined} preset={preset} onPick={() => onEvent({ type: 'menu_pick', presetId: preset.id })} />
      ))}
      <div className="bare-menu-once" data-alone={once.mode !== 'focus'}>
        <OnceRow mode={once.mode} text={once.text} field={field} onEvent={onEvent} onLeave={() => onEvent({ type: 'finish' })} />
      </div>
      {view !== null && (
        <div className="bare-menu-last">
          {view.canAdd && (
            <button type="button" className="bare-menu-item bare-menu-add" onClick={() => onPresets(true)}>
              <StepIcon sign="plus" />
              {PRESET_LIST_WORDS.add}
            </button>
          )}
          <button type="button" className="bare-menu-item bare-menu-edit" onClick={() => onPresets(false)}>
            {PRESET_LIST_WORDS.edit}
          </button>
        </div>
      )}
    </div>
  )
}
