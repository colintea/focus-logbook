import { describe, expect, it } from 'vitest'
import { FakeLocks } from './fakeTabs.ts'

// The stand-in for navigator.locks follows the browser's own rules, or the
// tests that use it prove nothing about real tabs.

describe('FakeLocks', () => {
  it('a request cancelled after another tab closed leaves the queue, and is never granted', async () => {
    const locks = new FakeLocks()
    const ran: string[] = []
    let letGo = (): void => undefined
    const held = locks.forTab('a').request('lock', {}, () => {
      ran.push('a')
      return new Promise((resolve) => {
        letGo = resolve
      })
    })
    const waitFor = (tab: string, signal?: AbortSignal): Promise<unknown> =>
      locks.forTab(tab).request('lock', { signal }, async () => {
        ran.push(tab)
      })
    void waitFor('b')
    const cancel = new AbortController()
    const c = waitFor('c', cancel.signal)
    await Promise.resolve()
    expect([locks.holder('lock'), locks.queued('lock')]).toEqual(['a', ['b', 'c']])

    // Closing a tab makes a new queue; the cancelled request has to leave that one.
    locks.closeTab('b')
    cancel.abort()
    await expect(c).rejects.toMatchObject({ name: 'AbortError' })
    expect(locks.queued('lock')).toEqual([])

    letGo()
    await held
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(ran).toEqual(['a'])
    expect(locks.holder('lock')).toBeUndefined()
  })
})
