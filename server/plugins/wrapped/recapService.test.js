import { describe, expect, it } from 'vitest'
import { createRecapService } from './recapService.js'

const reply = (body, status = 200) => ({ ok: status === 200, status, json: async () => body })

function setup({ calendarFails = false } = {}) {
  const calls = []
  const ha = async (apiPath) => {
    calls.push(apiPath.split('?')[0])
    if (apiPath === '/config') return reply({ time_zone: 'America/Toronto' })
    if (apiPath.startsWith('/calendars/')) return calendarFails ? reply({}, 500) : reply([{ summary: 'Piscine', start: { date: '2026-07-01' }, end: { date: '2026-07-02' } }])
    if (apiPath.startsWith('/services/todo/get_items')) {
      return reply({ service_response: { 'todo.menu': { items: [{ summary: 'Tacos', status: 'completed', completed: '2026-08-01T22:00:00+00:00' }] } } })
    }
    throw new Error(`unexpected ${apiPath}`)
  }
  const haCommand = async (command) => (command.type === 'recorder/get_statistics_metadata'
    ? [{ statistic_id: 'sensor.out', statistics_unit_of_measurement: '°C' }]
    : { 'sensor.out': [{ start: Date.parse('2026-07-08T05:00:00Z'), mean: 25, min: 18, max: 30 }] })
  const immich = async () => reply({ assets: { items: [{ id: 'a1', type: 'IMAGE', localDateTime: '2026-07-24T10:00:00.000Z', exifInfo: { city: 'Saguenay' } }], nextPage: null } })
  const config = () => ({
    calendars: [{ entity: 'calendar.famille' }],
    meals: [{ name: 'Menu', entity: 'todo.menu' }],
    plugins: { immich: { enabled: true }, wrapped: { outdoor: { temperature: 'sensor.out' } } },
  })
  let clock = new Date('2026-12-04T12:00:00Z')
  const service = createRecapService({ ha, haCommand, immich, config, now: () => clock, log: { warn: () => {} } })
  return { service, calls, tick: (ms) => { clock = new Date(clock.getTime() + ms) } }
}

describe('createRecapService', () => {
  it('fills every section and serves photos through the Immich proxy', async () => {
    const recap = await setup().service.recap(2026)
    expect(recap.calendar.total).toBe(1)
    expect(recap.meals.top).toEqual([])
    expect(recap.meals.total).toBe(1)
    expect(recap.outdoor.temperature.hottest).toEqual({ value: 30, day: '2026-07-08' })
    expect(recap.photos.busiestDay.urls).toEqual(['/api/plugins/immich/assets/a1'])
    expect(recap.errors).toEqual({})
  })

  it('leaves out a failing section and says why, keeping the others', async () => {
    const recap = await setup({ calendarFails: true }).service.recap(2026)
    expect(recap.calendar).toBeNull()
    expect(recap.errors).toEqual({ calendar: 'Home Assistant /calendars/calendar.famille: HTTP 500' })
    expect(recap.meals.total).toBe(1)
  })

  it('answers from its cache for an hour, unless asked for a fresh one', async () => {
    const { service, calls, tick } = setup()
    await service.recap(2026)
    const afterFirst = calls.length
    await service.recap(2026)
    expect(calls.length).toBe(afterFirst)
    await service.recap(2026, { fresh: true })
    expect(calls.length).toBe(afterFirst * 2)
    tick(61 * 60_000)
    await service.recap(2026)
    expect(calls.length).toBe(afterFirst * 3)
  })
})
