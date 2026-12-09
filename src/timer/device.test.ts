import { describe, expect, it } from 'vitest'
import { deviceContext } from './device.ts'
import { isTimeZone } from './localTime.ts'

describe('deviceContext', () => {
  it('passes the given time through and reads the zone and IDs from the device', () => {
    const context = deviceContext(1_765_202_400_000)

    expect(context.now).toBe(1_765_202_400_000)
    expect(isTimeZone(context.timeZone)).toBe(true)

    const first = context.newSessionId()
    expect(first).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/)
    expect(context.newSessionId()).not.toBe(first)
  })
})
