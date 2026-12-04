import { describe, expect, it } from 'vitest'
import { fmtDay, inChipWindow, recapYear } from './recapYear'

describe('recapYear', () => {
  it('is the year ending in December, the year just ended in January, else last year', () => {
    expect(recapYear(new Date(2026, 11, 4))).toBe(2026)
    expect(recapYear(new Date(2027, 0, 15))).toBe(2026)
    expect(recapYear(new Date(2027, 5, 1))).toBe(2026)
  })

  it('shows the chip in December and January only', () => {
    expect(inChipWindow(new Date(2026, 11, 1))).toBe(true)
    expect(inChipWindow(new Date(2027, 0, 31))).toBe(true)
    expect(inChipWindow(new Date(2027, 1, 1))).toBe(false)
  })
})

describe('fmtDay', () => {
  it('writes the first of the month "1er" in French', () => {
    expect(fmtDay('2026-07-01', 'fr-CA')).toBe('1er juillet')
    expect(fmtDay('2026-07-08', 'fr-CA')).toBe('8 juillet')
    expect(fmtDay('2026-07-01', 'en-US')).toBe('July 1')
  })
})
