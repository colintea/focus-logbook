import { createContext, useContext } from 'react'

/** The pop-out as the rest of the app sees it (D-119, D-120). */
export interface PopOutControls {
  /** The pages show the pop-out button at the top right (popOutButtonShown). */
  readonly buttonShown: boolean
  /** The pop-out is open. */
  readonly open: boolean
  /** Opens the pop-out, or closes it while it is open. Call it from the button's click or key press: opening needs one. */
  readonly toggle: () => void
  /** Whether it is open right now, for code that runs outside a render: the alerter (D-120). */
  readonly isOpen: () => boolean
  /**
   * Calls `listener` each time a preset switch made in the pop-out has been
   * applied, so the Timer page can close its time edit popover and preset
   * editor (D-121). Returns the function that stops.
   */
  readonly onPresetSwitch: (listener: () => void) => () => void
}

export const PopOutContext = createContext<PopOutControls | null>(null)

/**
 * The pop-out, from PopOutProvider around the whole app; null without one
 * (the smoke tests' server renders of a single page), where there is no
 * pop-out and no button.
 */
export function usePopOut(): PopOutControls | null {
  return useContext(PopOutContext)
}
