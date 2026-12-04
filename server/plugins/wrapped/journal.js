/**
 * The yearly journal: what tracked entities did each day, kept as daily totals.
 * `live` holds what is in progress (a light on since…, a list's items) so a restart picks up where it left off.
 * Every recorder here is pure: it mutates the journal it is given and nothing else.
 */

export const SUPPORTED_DOMAINS = new Set(['todo', 'light', 'binary_sensor', 'lock', 'alarm_control_panel', 'climate', 'counter'])

/** Lights on between midnight and this hour count as "night" minutes. */
const NIGHT_END_HOUR = 5
const QUARTER_HOUR_MS = 15 * 60_000
const DAY_MS = 24 * 60 * 60_000
const UNKNOWN_STATES = new Set(['unavailable', 'unknown'])
const UNLOCKED_STATES = new Set(['unlocked', 'open'])
const ALARM_STATES = new Set(['armed_home', 'armed_away', 'armed_night', 'armed_vacation', 'disarmed', 'triggered'])

export const domainOf = (entityId) => entityId.split('.')[0]

export function createJournal(year) {
  return { version: 1, year, startedAt: null, savedAt: null, days: {}, live: {} }
}

const formatters = new Map()

/** Local calendar day and hour of `date` in `timeZone`. */
export function localTime(date, timeZone) {
  if (!formatters.has(timeZone)) {
    formatters.set(timeZone, new Intl.DateTimeFormat('en-CA', {
      timeZone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', hourCycle: 'h23',
    }))
  }
  const parts = Object.fromEntries(formatters.get(timeZone).formatToParts(date).map((p) => [p.type, p.value]))
  return { day: `${parts.year}-${parts.month}-${parts.day}`, hour: Number(parts.hour), year: Number(parts.year) }
}

const round2 = (n) => Math.round(n * 100) / 100

function bump(target, key, by = 1) {
  target[key] = round2((target[key] ?? 0) + by)
}

function statsFor(journal, day, entityId) {
  const days = (journal.days[day] ??= {})
  return (days[entityId] ??= {})
}

function bumpHour(stats, hour) {
  stats.hours ??= {}
  bump(stats.hours, hour)
}

/** Adds on-time to each local day it covers, in quarter-hour steps so day and night boundaries stay exact. */
function addOnTime(journal, entityId, from, to, timeZone) {
  for (let t = from; t < to;) {
    const next = Math.min(to, (Math.floor(t / QUARTER_HOUR_MS) + 1) * QUARTER_HOUR_MS)
    const { day, hour } = localTime(new Date(t), timeZone)
    const stats = statsFor(journal, day, entityId)
    const minutes = (next - t) / 60_000
    bump(stats, 'minutes', minutes)
    if (hour < NIGHT_END_HOUR) bump(stats, 'night', minutes)
    t = next
  }
}

function recordLight(journal, entityId, state, at, timeZone) {
  const live = journal.live[entityId]
  const isOn = state === 'on'
  if (!live) {
    journal.live[entityId] = { state, since: isOn ? at.toISOString() : null }
    return
  }
  const wasOn = live.state === 'on'
  if (isOn && !wasOn) {
    bump(statsFor(journal, localTime(at, timeZone).day, entityId), 'on')
    live.since = at.toISOString()
  }
  if (!isOn && wasOn) {
    if (live.since) addOnTime(journal, entityId, Date.parse(live.since), at.getTime(), timeZone)
    live.since = null
  }
  live.state = state
}

/** Counts transitions into `isHit` states, by local hour. */
function recordTransitions(journal, entityId, state, at, timeZone, isHit) {
  const live = journal.live[entityId]
  journal.live[entityId] = { state }
  if (!live || live.state === state || !isHit(state, live.state)) return
  const { day, hour } = localTime(at, timeZone)
  const stats = statsFor(journal, day, entityId)
  bump(stats, 'hits')
  bumpHour(stats, hour)
}

function recordAlarm(journal, entityId, state, at, timeZone) {
  const live = journal.live[entityId]
  journal.live[entityId] = { state }
  if (!live || live.state === state || !ALARM_STATES.has(state)) return
  bump(statsFor(journal, localTime(at, timeZone).day, entityId), state)
}

const setpointOf = (attributes = {}) => {
  if (attributes.temperature != null) return String(attributes.temperature)
  if (attributes.target_temp_low != null || attributes.target_temp_high != null) {
    return `${attributes.target_temp_low}–${attributes.target_temp_high}`
  }
  return null
}

function recordClimate(journal, entityId, newState, at, timeZone) {
  const setpoint = setpointOf(newState.attributes)
  if (setpoint === null) return
  const live = journal.live[entityId]
  journal.live[entityId] = { setpoint }
  if (live && live.setpoint !== setpoint) bump(statsFor(journal, localTime(at, timeZone).day, entityId), 'changes')
}

function recordCounter(journal, entityId, state, at, timeZone) {
  const value = Number(state)
  if (!Number.isFinite(value)) return
  const live = journal.live[entityId]
  journal.live[entityId] = { value }
  const stats = statsFor(journal, localTime(at, timeZone).day, entityId)
  stats.max = Math.max(stats.max ?? value, value)
  if (!live) return
  if (value > live.value) bump(stats, 'up', value - live.value)
  if (value < live.value) bump(stats, 'resets')
}

/**
 * Records an entity's new state. Its first sighting only sets the starting point: nothing is counted
 * until a change from a known state, and unavailable/unknown states are ignored.
 */
export function recordState(journal, entityId, newState, at, timeZone) {
  const state = newState?.state
  if (state == null || UNKNOWN_STATES.has(state)) return
  switch (domainOf(entityId)) {
    case 'light': return recordLight(journal, entityId, state, at, timeZone)
    case 'binary_sensor': return recordTransitions(journal, entityId, state, at, timeZone, (now, before) => now === 'on' && before === 'off')
    case 'lock': return recordTransitions(journal, entityId, state, at, timeZone,
      (now, before) => UNLOCKED_STATES.has(now) && !UNLOCKED_STATES.has(before))
    case 'alarm_control_panel': return recordAlarm(journal, entityId, state, at, timeZone)
    case 'climate': return recordClimate(journal, entityId, newState, at, timeZone)
    case 'counter': return recordCounter(journal, entityId, state, at, timeZone)
  }
}

const itemKey = (summary) => (summary ?? '').trim().toLowerCase()

/**
 * Compares a list's items with the last ones seen: an item that becomes open is "added" (a crossed-off
 * grocery item put back counts again), one that gets checked is "done", with how long it waited.
 * The first time a list is seen only its items are remembered.
 */
export function recordItems(journal, entityId, items, at, timeZone) {
  const previous = journal.live[entityId]?.items
  const next = {}
  let stats = null
  const dayStats = () => (stats ??= statsFor(journal, localTime(at, timeZone).day, entityId))

  for (const item of items) {
    const name = itemKey(item.summary)
    if (!item.uid || !name) continue
    const open = item.status === 'needs_action'
    const before = previous?.[item.uid]
    next[item.uid] = { name, open, since: open ? (before?.open ? before.since : at.toISOString()) : null }
    if (!previous) continue

    if (open && !before?.open) {
      dayStats().added ??= {}
      bump(dayStats().added, name)
    } else if (!open && before?.open) {
      dayStats().done ??= {}
      bump(dayStats().done, name)
      const waited = Math.floor((at.getTime() - Date.parse(before.since)) / DAY_MS)
      if (waited > (dayStats().longest?.days ?? 0)) dayStats().longest = { name, days: waited }
    }
  }
  journal.live[entityId] = { items: next }
}

/** Ends a light's on-time at `at`, for a light found off after a gap (restart, plugin turned back on). */
export function closeLight(journal, entityId, at, timeZone) {
  const live = journal.live[entityId]
  if (live?.state !== 'on' || !live.since) return
  const from = Date.parse(live.since)
  if (at.getTime() > from) addOnTime(journal, entityId, from, at.getTime(), timeZone)
  journal.live[entityId] = { state: 'off', since: null }
}

const assigned = (rows) => (Array.isArray(rows) ? rows.map((row) => row?.entity).filter(Boolean) : [])

/** Entities to journal: the dashboard's lists, lights, locks, alarm, thermostat and counters, plus the plugin's extras. */
export function trackedEntities(config = {}) {
  const smartHome = config.smartHome ?? {}
  const ids = [
    ...assigned(config.tasks), ...assigned(config.meals), ...assigned(config.lists), ...assigned(config.rewards),
    ...assigned(smartHome.lights), ...assigned(smartHome.locks), smartHome.alarm, smartHome.climate,
    ...assigned(config.plugins?.wrapped?.track),
  ]
  return new Set(ids.filter((id) => typeof id === 'string' && SUPPORTED_DOMAINS.has(domainOf(id))))
}
