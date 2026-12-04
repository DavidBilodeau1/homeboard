import { describe, expect, it } from 'vitest'
import { calendarStats, isHidden, mealStats, outdoorStats, photoStats } from './recap.js'

const TZ = 'America/Toronto'
const allDay = (summary, start, end) => ({ summary, start: { date: start }, end: { date: end } })
const timed = (summary, dateTime) => ({ summary, start: { dateTime }, end: { dateTime } })

describe('isHidden', () => {
  it('matches words inside titles, ignoring accents and case', () => {
    expect(isHidden('Écho 2e trimestre', ['echo'])).toBe(true)
    expect(isHidden('Physio Alphonse', ['PHYSIO'])).toBe(true)
    expect(isHidden('Piscine', ['echo', ''])).toBe(false)
  })
})

describe('calendarStats', () => {
  const events = [
    ...['2026-01-07', '2026-03-04', '2026-10-14', '2026-10-21'].map((day) => timed('Piscine', `${day}T18:00:00-05:00`)),
    ...['2026-10-07', '2026-10-08', '2026-10-09'].map((day) => timed('Écho', `${day}T09:00:00-04:00`)),
    timed('Ongles', '2026-10-14T10:00:00-04:00'),
    allDay('Vacances', '2026-08-01', '2026-08-15'),
    allDay('Vacances', '2026-08-01', '2026-08-15'),
    allDay('Protocole Chicoutimi', '2026-05-04', '2026-05-09'),
    timed('Réveillon', '2027-01-01T04:30:00Z'), // Dec 31 at 23:30 in Toronto
    timed('Last year', '2025-12-30T12:00:00Z'),
  ]
  const stats = calendarStats(events, { year: 2026, timeZone: TZ, hide: ['écho', 'protocole'] })

  it('counts the year\'s events by local day, month and weekday', () => {
    expect(stats.total).toBe(12)
    expect(stats.months[9]).toBe(6)
    expect(stats.busiestMonth).toBe(9)
    expect(stats.busiestWeekday).toBe(3) // Wednesday
    expect(stats.busiestDay).toEqual({ day: '2026-10-14', count: 2 })
  })

  it('ranks titles seen at least three times, leaving hidden ones out', () => {
    expect(stats.top).toEqual([{ title: 'Piscine', count: 4 }])
  })

  it('lists multi-day stays once each, longest first', () => {
    expect(stats.trips).toEqual([{ title: 'Vacances', days: 14, start: '2026-08-01' }])
  })

  it('has nothing to show for an empty year', () => {
    expect(calendarStats(events, { year: 2024, timeZone: TZ })).toBeNull()
  })
})

describe('mealStats', () => {
  const meal = (summary, completed, status = 'completed') => ({ summary, completed, status })
  it('counts meals checked off during the year and ranks the repeated ones', () => {
    const stats = mealStats([
      meal('Pizza maison', '2026-07-13T21:49:05+00:00'),
      meal('pizza maison ', '2026-08-02T21:00:00+00:00'),
      meal('Tacos', '2026-08-10T21:00:00+00:00'),
      meal('Soupe', '2026-08-11T21:00:00+00:00'),
      meal('Tacos', '2026-11-30T17:35:45+00:00'),
      meal('Lasagne', null),
      meal('Chili', '2025-12-01T17:00:00+00:00'),
      meal('Pâté', undefined, 'needs_action'),
    ], { year: 2026, timeZone: TZ })
    expect(stats).toEqual({
      total: 5,
      distinct: 3,
      from: '2026-07-13',
      busiestMonth: 7,
      top: [{ name: 'Pizza maison', count: 2 }, { name: 'Tacos', count: 2 }],
    })
  })
})

describe('photoStats', () => {
  const asset = (id, localDateTime, city, type = 'IMAGE') => ({ id, localDateTime, type, exifInfo: { city } })
  it('finds the busiest day with a few of its pictures, and the cities', () => {
    const stats = photoStats([
      asset('a', '2026-07-24T10:00:00.000Z', 'Saguenay'),
      asset('b', '2026-07-24T11:00:00.000Z', 'Saguenay', 'VIDEO'),
      asset('c', '2026-07-24T12:00:00.000Z', 'Saguenay'),
      asset('d', '2026-03-01T12:00:00.000Z', 'Québec'),
      asset('e', '2026-03-02T12:00:00.000Z', null),
      asset('f', '2025-07-24T12:00:00.000Z', 'Paris'),
    ], { year: 2026 })
    expect(stats).toEqual({
      total: 5,
      days: 3,
      busiestMonth: 6,
      busiestDay: { day: '2026-07-24', count: 3, ids: ['a', 'c'] },
      cities: { count: 2, top: ['Saguenay', 'Québec'] },
    })
  })
})

describe('outdoorStats', () => {
  const row = (day, min, mean, max) => ({ start: Date.parse(`${day}T05:00:00Z`), min, mean, max })
  it('finds the extremes, converting a Fahrenheit series labelled as Celsius', () => {
    const stats = outdoorStats({
      temperature: { unit: '°C', rows: [row('2026-07-08', 18, 25, 30.8), row('2026-12-02', -11, -7, -2)] },
      pool: { unit: '°C', rows: [row('2026-08-08', 81.5, 83.8, 86.1), row('2026-08-09', 81, 82.6, 84.1)] },
      air: { unit: null, rows: [row('2026-07-01', 10, 30, 45), row('2026-09-30', 40, 90, 159), row('2026-10-01', 20, 40, 60)] },
    }, { year: 2026, timeZone: TZ, airThreshold: 50 })
    expect(stats).toEqual({
      from: '2026-07-01',
      temperature: { hottest: { value: 30.8, day: '2026-07-08' }, coldest: { value: -11, day: '2026-12-02' } },
      pool: { warmest: { value: 30.1, day: '2026-08-08' } },
      air: { worst: { value: 159, day: '2026-09-30' }, badDays: 2, threshold: 50 },
    })
  })

  it('has nothing to show without statistics', () => {
    expect(outdoorStats({}, { year: 2026, timeZone: TZ, airThreshold: 50 })).toBeNull()
  })
})
