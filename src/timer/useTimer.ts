import { createContext, useContext, useSyncExternalStore } from 'react'
import type { TimerAction } from './display.ts'
import type { TimerSnapshot, TimerStore } from './timerStore.ts'

/** The app's one timer store, provided by TimerProvider around the whole app. */
export const TimerStoreContext = createContext<TimerStore | null>(null)

/** The timer as it is now, and the button actions. Re-renders only when what the screen shows changes. */
export function useTimer(): { snapshot: TimerSnapshot; act: (action: TimerAction) => void } {
  const store = useContext(TimerStoreContext)
  if (store === null) {
    throw new Error('useTimer must be used inside TimerProvider.')
  }
  // The server snapshot (the smoke tests' server renders) is the store's current snapshot.
  const snapshot = useSyncExternalStore(store.subscribe, store.getSnapshot, store.getSnapshot)
  return { snapshot, act: store.act }
}
