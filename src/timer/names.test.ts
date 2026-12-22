import { describe, expect, it } from 'vitest'
import { NAME_MAX_CHARACTERS, nameKey, nameLength, sameName, trimName } from './names.ts'

describe('names (D-91; tags reuse these in slice 9)', () => {
  it('trims spaces and other blank characters at the ends, and nothing inside', () => {
    expect(trimName('  Deep work  ')).toBe('Deep work')
    expect(trimName('\tDeep  work\n')).toBe('Deep  work')
    expect(trimName('   ')).toBe('')
  })

  it('counts characters as a person does: an emoji or an accented letter is one', () => {
    expect(NAME_MAX_CHARACTERS).toBe(24)
    expect(nameLength('Deep work')).toBe(9)
    expect(nameLength('📚')).toBe(1)
    // "é" as one code point, and as "e" plus a combining accent: one character either way.
    expect(nameLength('Café')).toBe(4)
    expect(nameLength('Café')).toBe(4)
  })

  it('compares names ignoring case and the spaces at the ends', () => {
    expect(sameName('deep work', 'Deep Work')).toBe(true)
    expect(sameName('DEEP WORK', '  deep work ')).toBe(true)
    expect(sameName('Deep work', 'Deep  work')).toBe(false)
    expect(sameName('Deep work', 'Deepwork')).toBe(false)
  })

  it('folds case beyond ASCII, and treats the two ways of writing an accent as the same name', () => {
    expect(sameName('ÉCOLE', 'école')).toBe(true)
    expect(sameName('Café', 'CAFÉ')).toBe(true)
    expect(sameName('STRASSE', 'straße')).toBe(true)
  })

  it('gives the form names are compared in, which is stored as the key of a living note: these exact texts must not change (D-147)', () => {
    expect(nameKey('Reply to emails')).toBe('reply to emails')
    expect(nameKey(' reply to EMAILS ')).toBe('reply to emails')
    expect(nameKey('')).toBe('')
    expect(nameKey('   ')).toBe('')
    // One form for an accent, however it was typed; ß as its two capitals; a Greek final sigma as the usual one.
    expect(nameKey('Cafe\u0301')).toBe('caf\u00e9')
    expect(nameKey('CAF\u00c9')).toBe('caf\u00e9')
    expect(nameKey('Straße')).toBe('strasse')
    expect(nameKey('Λόγος')).toBe(nameKey('ΛΌΓΟΣ'))
  })

  it('keeps accents: "Café" and "Cafe" are different names', () => {
    expect(sameName('Café', 'Cafe')).toBe(false)
  })
})
