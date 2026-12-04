import fs from 'fs'
import os from 'os'
import path from 'path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { createRecorder } from './recorder.js'

const CONFIG = {
  lists: [{ name: 'Épicerie', entity: 'todo.epicerie' }],
  smartHome: { lights: [{ name: 'Salon', entity: 'light.salon' }] },
  plugins: { wrapped: { enabled: true } },
}

/** A Home Assistant holding a light and a grocery list. */
function fakeHa() {
  const ha = {
    light: 'off',
    items: [{ uid: '1', summary: 'Lait', status: 'needs_action' }],
    fail: false,
  }
  const reply = (body) => ({ ok: true, status: 200, json: async () => body })
  ha.fetch = async (apiPath) => {
    if (ha.fail) return { ok: false, status: 502, json: async () => ({}) }
    if (apiPath === '/config') return reply({ time_zone: 'America/Toronto' })
    if (apiPath === '/states') return reply([{ entity_id: 'light.salon', state: ha.light, attributes: {} }, { entity_id: 'todo.epicerie', state: '1' }])
    if (apiPath.startsWith('/services/todo/get_items')) return reply({ service_response: { 'todo.epicerie': { items: ha.items } } })
    throw new Error(`unexpected ${apiPath}`)
  }
  return ha
}

describe('createRecorder', () => {
  let dir
  let clock
  let ha
  let enabled
  const quiet = { log: () => {}, warn: () => {} }
  const at = (iso) => { clock = new Date(iso) }
  const recorder = () => createRecorder({ dir, ha: (apiPath, init) => ha.fetch(apiPath, init), config: () => CONFIG, enabled: () => enabled, now: () => clock, log: quiet })
  const saved = (year = 2026) => JSON.parse(fs.readFileSync(path.join(dir, 'journal', `${year}.json`), 'utf8'))

  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wrapped-'))
    ha = fakeHa()
    enabled = true
    at('2026-12-05T13:00:00Z')
  })
  afterEach(() => fs.rmSync(dir, { recursive: true, force: true }))

  it('starts from Home Assistant\'s current states and saves the year file', async () => {
    const r = recorder()
    await r.tick()
    expect(r.status()).toMatchObject({ running: true, year: 2026, since: '2026-12-05T13:00:00.000Z', days: 0, error: null })
    expect(saved().live['todo.epicerie'].items['1']).toMatchObject({ name: 'lait', open: true })
  })

  it('records changes and saves them on the next tick', async () => {
    const r = recorder()
    await r.tick()
    at('2026-12-05T23:00:00Z')
    r.onStateChange('light.salon', { state: 'on' })
    r.onStateChange('light.other', { state: 'on' })
    at('2026-12-05T23:30:00Z')
    r.onStateChange('light.salon', { state: 'off' })
    await r.tick()
    expect(saved().days['2026-12-05']).toEqual({ 'light.salon': { on: 1, minutes: 30 } })
  })

  it('reads lists again every ten minutes, catching changes that kept their count', async () => {
    const r = recorder()
    await r.tick()
    ha.items = [{ uid: '1', summary: 'Lait', status: 'completed' }, { uid: '2', summary: 'Pain', status: 'needs_action' }]
    at('2026-12-05T13:05:00Z')
    await r.tick()
    expect(saved().days).toEqual({})
    at('2026-12-05T13:10:00Z')
    await r.tick()
    expect(saved().days['2026-12-05']['todo.epicerie']).toEqual({ done: { lait: 1 }, added: { pain: 1 } })
  })

  it('ignores a list read that comes back after a newer one', async () => {
    const r = recorder()
    await r.tick()
    const fetch = ha.fetch
    let release
    ha.fetch = async (apiPath, init) => {
      const response = await fetch(apiPath, init)
      if (!apiPath.startsWith('/services/todo')) return response
      await new Promise((resolve) => { release = resolve })
      return response
    }
    at('2026-12-05T13:10:00Z')
    const slow = r.tick()
    await new Promise((resolve) => setTimeout(resolve, 0))
    ha.fetch = fetch
    ha.items = [{ uid: '1', summary: 'Lait', status: 'completed' }]
    at('2026-12-05T13:20:00Z')
    await r.tick()
    release()
    await slow
    await r.tick()
    expect(saved().days['2026-12-05']['todo.epicerie']).toEqual({ done: { lait: 1 } })
  })

  it('after a restart, ends the on-time of a light found off at the last save', async () => {
    const first = recorder()
    await first.tick()
    at('2026-12-05T23:00:00Z')
    first.onStateChange('light.salon', { state: 'on' })
    at('2026-12-05T23:20:00Z')
    first.stop()

    ha.light = 'off'
    at('2026-12-06T02:00:00Z')
    await recorder().tick()
    expect(saved().days['2026-12-05']['light.salon']).toEqual({ on: 1, minutes: 20 })
  })

  it('does nothing while the plugin is off, and retries Home Assistant every five minutes', async () => {
    enabled = false
    const r = recorder()
    await r.tick()
    expect(fs.existsSync(path.join(dir, 'journal'))).toBe(false)

    enabled = true
    ha.fail = true
    await r.tick()
    expect(r.status()).toMatchObject({ running: false, error: 'Home Assistant /config: HTTP 502' })
    ha.fail = false
    at('2026-12-05T13:04:00Z')
    await r.tick()
    expect(r.status().running).toBe(false)
    at('2026-12-05T13:05:00Z')
    await r.tick()
    expect(r.status().running).toBe(true)
  })

  it('starts a new file at New Year, keeping what is in progress', async () => {
    const r = recorder()
    await r.tick()
    r.onStateChange('light.salon', { state: 'on' })
    at('2027-01-01T05:30:00Z')
    await r.tick()
    expect(saved(2026).live['light.salon'].state).toBe('on')
    expect(saved(2027)).toMatchObject({ year: 2027, startedAt: '2027-01-01T05:30:00.000Z' })
    expect(saved(2027).live['light.salon'].state).toBe('on')
  })
})
