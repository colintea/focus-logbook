import { createContext, useContext, useSyncExternalStore } from 'react'
import type { TimerSnapshot, TimerStore } from './timerStore.ts'

/** The app's one timer store, provided by TimerProvider around the whole app. */
export const TimerStoreContext = createContext<TimerStore | null>(null)

function useStore(): TimerStore {
  const store = useContext(TimerStoreContext)
  if (store === null) {
    throw new Error('useTimer must be used inside TimerProvider.')
  }
  return store
}

/** The timer's change listener, for a part of the page that must act on a change before React re-renders, and doesn't render each second. */
export function useTimerSource(): Pick<TimerStore, 'subscribe'> {
  return useStore()
}

/**
 * The timer as it is now, and the store to act on it. Re-renders only when
 * what the screen shows changes.
 */
export function useTimer(): { snapshot: TimerSnapshot; store: TimerStore } {
  const store = useStore()
  // The server snapshot (the smoke tests' server renders) is the store's current snapshot.
  const snapshot = useSyncExternalStore(store.subscribe, store.getSnapshot, store.getSnapshot)
  return { snapshot, store }
}
