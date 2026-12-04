import { describe, expect, it } from 'vitest'
import { closeLight, createJournal, localTime, recordItems, recordState, trackedEntities } from './journal.js'

const TZ = 'America/Toronto'
// December in Toronto is UTC-5
const local = (day, time) => new Date(`${day}T${time}:00-05:00`)
const state = (value, attributes = {}) => ({ state: value, attributes })

function replay(entityId, steps) {
  const journal = createJournal(2026)
  for (const [at, value] of steps) recordState(journal, entityId, typeof value === 'string' ? state(value) : value, at, TZ)
  return journal
}

describe('localTime', () => {
  it('gives the day and hour in the home time zone', () => {
    expect(localTime(new Date('2026-12-06T04:30:00Z'), TZ)).toEqual({ day: '2026-12-05', hour: 23, year: 2026 })
  })
})

describe('lights', () => {
  it('splits on-time across midnight and counts night minutes', () => {
    const journal = replay('light.salon', [
      [local('2026-12-05', '20:00'), 'off'],
      [local('2026-12-05', '23:30'), 'on'],
      [local('2026-12-06', '01:15'), 'off'],
    ])
    expect(journal.days['2026-12-05']['light.salon']).toEqual({ on: 1, minutes: 30 })
    expect(journal.days['2026-12-06']['light.salon']).toEqual({ minutes: 75, night: 75 })
    expect(journal.live['light.salon']).toEqual({ state: 'off', since: null })
  })

  it('counts nothing on first sighting and ignores unavailable', () => {
    const journal = replay('light.salon', [
      [local('2026-12-05', '18:00'), 'on'],
      [local('2026-12-05', '18:30'), 'unavailable'],
      [local('2026-12-05', '18:40'), 'on'],
      [local('2026-12-05', '19:00'), 'off'],
    ])
    expect(journal.days['2026-12-05']['light.salon']).toEqual({ minutes: 60 })
  })

  it('ends on-time at a given moment when found off after a gap', () => {
    const journal = replay('light.salon', [[local('2026-12-05', '18:00'), 'off'], [local('2026-12-05', '18:10'), 'on']])
    closeLight(journal, 'light.salon', local('2026-12-05', '18:40'), TZ)
    expect(journal.days['2026-12-05']['light.salon']).toEqual({ on: 1, minutes: 30 })
    expect(journal.live['light.salon'].state).toBe('off')
  })
})

describe('detections, locks and alarms', () => {
  it('counts a detector turning on from off, by hour', () => {
    const journal = replay('binary_sensor.driveway_person', [
      [local('2026-12-05', '08:00'), 'on'],
      [local('2026-12-05', '08:01'), 'off'],
      [local('2026-12-05', '08:05'), 'on'],
      [local('2026-12-05', '08:06'), 'unavailable'],
      [local('2026-12-05', '17:20'), 'off'],
      [local('2026-12-05', '17:25'), 'on'],
    ])
    expect(journal.days['2026-12-05']['binary_sensor.driveway_person']).toEqual({ hits: 2, hours: { 8: 1, 17: 1 } })
  })

  it('counts an unlock once through its transition', () => {
    const journal = replay('lock.front_door', [
      [local('2026-12-05', '07:00'), 'locked'],
      [local('2026-12-05', '07:30'), 'unlocking'],
      [local('2026-12-05', '07:30'), 'unlocked'],
      [local('2026-12-05', '07:40'), 'locked'],
    ])
    expect(journal.days['2026-12-05']['lock.front_door']).toEqual({ hits: 1, hours: { 7: 1 } })
  })

  it('counts each settled alarm mode, not the arming in between', () => {
    const journal = replay('alarm_control_panel.home', [
      [local('2026-12-05', '07:00'), 'disarmed'],
      [local('2026-12-05', '08:00'), 'arming'],
      [local('2026-12-05', '08:01'), 'armed_away'],
      [local('2026-12-05', '17:00'), 'disarmed'],
    ])
    expect(journal.days['2026-12-05']['alarm_control_panel.home']).toEqual({ armed_away: 1, disarmed: 1 })
  })
})

describe('thermostat and counters', () => {
  it('counts setpoint changes only', () => {
    const journal = replay('climate.tstat', [
      [local('2026-12-05', '07:00'), state('heat', { temperature: 20 })],
      [local('2026-12-05', '07:05'), state('heat', { temperature: 21 })],
      [local('2026-12-05', '07:10'), state('off', { temperature: 21 })],
      [local('2026-12-05', '22:00'), state('heat', { target_temp_low: 18, target_temp_high: 24 })],
    ])
    expect(journal.days['2026-12-05']['climate.tstat']).toEqual({ changes: 2 })
  })

  it('keeps a counter\'s increases, resets and best value of the day', () => {
    const journal = replay('counter.jours_sans_accident', [
      [local('2026-12-05', '00:00'), '5'],
      [local('2026-12-05', '12:00'), '7'],
      [local('2026-12-05', '15:00'), '0'],
      [local('2026-12-05', '16:00'), '1'],
    ])
    expect(journal.days['2026-12-05']['counter.jours_sans_accident']).toEqual({ max: 7, up: 3, resets: 1 })
  })
})

describe('lists', () => {
  const item = (uid, summary, done = false) => ({ uid, summary, status: done ? 'completed' : 'needs_action' })

  it('remembers a list the first time, then counts additions and checks by name', () => {
    const journal = createJournal(2026)
    const id = 'todo.epicerie'
    recordItems(journal, id, [item('1', 'Lait'), item('2', 'Oeufs', true)], local('2026-12-01', '09:00'), TZ)
    expect(journal.days).toEqual({})

    recordItems(journal, id, [item('1', 'Lait', true), item('2', 'Oeufs', true), item('3', ' Pain ')], local('2026-12-05', '10:00'), TZ)
    expect(journal.days['2026-12-05'][id]).toEqual({ done: { lait: 1 }, longest: { name: 'lait', days: 4 }, added: { pain: 1 } })

    // a crossed-off item put back on the list counts as added again; a removed one is just forgotten
    recordItems(journal, id, [item('1', 'LAIT'), item('2', 'Oeufs', true)], local('2026-12-05', '18:00'), TZ)
    expect(journal.days['2026-12-05'][id].added).toEqual({ pain: 1, lait: 1 })
    expect(Object.keys(journal.live[id].items)).toEqual(['1', '2'])
  })

  it('keeps when an item was first added while it stays open', () => {
    const journal = createJournal(2026)
    const id = 'todo.maison'
    recordItems(journal, id, [], local('2026-11-01', '09:00'), TZ)
    recordItems(journal, id, [item('a', 'Réparer la moustiquaire')], local('2026-11-02', '09:00'), TZ)
    recordItems(journal, id, [item('a', 'Réparer la moustiquaire')], local('2026-11-20', '09:00'), TZ)
    recordItems(journal, id, [item('a', 'Réparer la moustiquaire', true)], local('2026-12-05', '09:00'), TZ)
    expect(journal.days['2026-12-05'][id].longest).toEqual({ name: 'réparer la moustiquaire', days: 33 })
  })
})

describe('trackedEntities', () => {
  it('takes the dashboard\'s entities and the plugin\'s extras, in supported domains only', () => {
    const ids = trackedEntities({
      tasks: [{ name: 'Maison', entity: 'todo.maison' }, { name: 'New', entity: null }],
      meals: [{ name: 'Menu', entity: 'todo.menu' }],
      rewards: [{ name: 'Stars', entity: 'counter.stars' }],
      smartHome: {
        climate: 'climate.tstat',
        alarm: 'alarm_control_panel.home',
        lights: [{ name: 'Salon', entity: 'light.salon' }],
        locks: [{ name: 'Porte', entity: 'lock.front_door' }],
        sensors: [{ name: 'Piscine', entity: 'sensor.pool' }],
      },
      plugins: { wrapped: { track: [{ name: 'Allée', entity: 'binary_sensor.driveway_person' }, { name: 'x', entity: 'sensor.x' }] } },
    })
    expect([...ids].sort()).toEqual([
      'alarm_control_panel.home', 'binary_sensor.driveway_person', 'climate.tstat', 'counter.stars',
      'light.salon', 'lock.front_door', 'todo.maison', 'todo.menu',
    ])
  })
})
