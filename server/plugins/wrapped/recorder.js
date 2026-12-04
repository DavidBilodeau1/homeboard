import fs from 'fs'
import path from 'path'
import { closeLight, createJournal, domainOf, localTime, recordItems, recordState, trackedEntities } from './journal.js'

const TICK_MS = 60_000
/** A list whose count doesn't change (one item added, another checked) sends no event: re-read lists this often. */
const LIST_SWEEP_MS = 10 * 60_000
const LIST_DEBOUNCE_MS = 2_000
const RETRY_MS = 5 * 60_000

/**
 * Keeps the journal while the plugin is enabled: records state changes as they arrive, saves at most once a
 * minute to `<dataDir>/journal/<year>.json`, and catches up with Home Assistant after a restart.
 */
export function createRecorder({ dir, ha, config, enabled, now = () => new Date(), log = console }) {
  const folder = path.join(dir, 'journal')
  const listTimers = new Map()
  let journal = null
  let timeZone = null
  let dirty = false
  let lastAttempt = -Infinity
  let lastSweep = 0
  let lastError = null
  let tracked = { source: undefined, ids: new Set() }
  let interval = null
  // reads of the same list can overlap (a change and the sweep): only a newer read may replace an older one
  let listReads = 0
  const listReadApplied = new Map()

  const trackedIds = () => {
    const current = config()
    if (current !== tracked.source) tracked = { source: current, ids: trackedEntities(current) }
    return tracked.ids
  }
  const trackedLists = () => [...trackedIds()].filter((id) => domainOf(id) === 'todo')
  const fileFor = (year) => path.join(folder, `${year}.json`)

  function readYear(year) {
    try {
      return JSON.parse(fs.readFileSync(fileFor(year), 'utf8'))
    } catch (e) {
      if (e.code === 'ENOENT') return null
      throw new Error(`cannot read ${fileFor(year)}: ${e.message}`, { cause: e })
    }
  }

  /** This year's journal, or a new one that carries over last year's lights and lists. */
  function load(year) {
    const current = readYear(year)
    if (current) return current
    const previous = readYear(year - 1)
    return { ...createJournal(year), live: previous?.live ?? {}, savedAt: previous?.savedAt ?? null }
  }

  function save() {
    journal.savedAt = now().toISOString()
    fs.mkdirSync(folder, { recursive: true })
    const file = fileFor(journal.year)
    fs.writeFileSync(`${file}.tmp`, JSON.stringify(journal))
    fs.renameSync(`${file}.tmp`, file)
    dirty = false
  }

  async function haJson(apiPath, init) {
    const r = await ha(apiPath, init)
    if (!r.ok) throw new Error(`Home Assistant ${apiPath.split('?')[0]}: HTTP ${r.status}`)
    return r.json()
  }

  async function refreshLists(ids) {
    if (!ids.length) return
    const read = ++listReads
    const res = await haJson('/services/todo/get_items?return_response', { method: 'POST', body: JSON.stringify({ entity_id: ids }) })
    if (!journal) return
    const at = now()
    for (const [id, { items }] of Object.entries(res.service_response ?? {})) {
      if ((listReadApplied.get(id) ?? 0) > read) continue
      listReadApplied.set(id, read)
      recordItems(journal, id, items ?? [], at, timeZone)
    }
    dirty = true
  }

  async function begin() {
    timeZone = (await haJson('/config')).time_zone || Intl.DateTimeFormat().resolvedOptions().timeZone
    const states = await haJson('/states')
    const at = now()
    const next = load(localTime(at, timeZone).year)
    // lights that went off while nothing was recording: their on-time ends at the last save
    const gapEnd = next.savedAt ? new Date(next.savedAt) : at
    const ids = trackedIds()
    for (const state of states) {
      if (!ids.has(state.entity_id) || domainOf(state.entity_id) === 'todo') continue
      if (domainOf(state.entity_id) === 'light' && state.state === 'off') closeLight(next, state.entity_id, gapEnd, timeZone)
      recordState(next, state.entity_id, state, at, timeZone)
    }
    next.startedAt ??= at.toISOString()
    journal = next
    lastSweep = at.getTime()
    await refreshLists(trackedLists()).catch((e) => log.warn(`[wrapped] lists not read: ${e.message}`))
    save()
    lastError = null
    log.log(`[wrapped] journal recording ${ids.size} entities into ${fileFor(journal.year)}`)
  }

  function rollOver(at) {
    const { year } = localTime(at, timeZone)
    if (year === journal.year) return
    save()
    journal = { ...createJournal(year), live: journal.live, startedAt: at.toISOString() }
    dirty = true
  }

  async function tick() {
    const at = now()
    if (!enabled()) {
      if (journal) pause()
      return
    }
    if (!journal) {
      if (at.getTime() - lastAttempt < RETRY_MS) return
      lastAttempt = at.getTime()
      try {
        await begin()
      } catch (e) {
        lastError = e.message
        log.warn(`[wrapped] journal not started, retrying in ${RETRY_MS / 60_000} min: ${e.message}`)
      }
      return
    }
    rollOver(at)
    if (at.getTime() - lastSweep >= LIST_SWEEP_MS) {
      lastSweep = at.getTime()
      await refreshLists(trackedLists()).catch((e) => log.warn(`[wrapped] lists not read: ${e.message}`))
    }
    if (dirty) save()
  }

  /** Saves and lets go of the journal; it is read back and caught up when recording resumes. */
  function pause() {
    listTimers.forEach(clearTimeout)
    listTimers.clear()
    if (dirty) save()
    journal = null
  }

  function onStateChange(entityId, newState) {
    if (!journal || !trackedIds().has(entityId)) return
    if (domainOf(entityId) !== 'todo') {
      recordState(journal, entityId, newState, now(), timeZone)
      dirty = true
      return
    }
    // a list's state is only its open count: read its items once the burst of changes settles
    clearTimeout(listTimers.get(entityId))
    listTimers.set(entityId, setTimeout(() => {
      listTimers.delete(entityId)
      refreshLists([entityId]).catch((e) => log.warn(`[wrapped] ${entityId} not read: ${e.message}`))
    }, LIST_DEBOUNCE_MS))
  }

  const runTick = () => tick().catch((e) => {
    lastError = e.message
    log.warn(`[wrapped] journal: ${e.message}`)
  })

  return {
    onStateChange,
    tick,
    start() {
      interval ??= setInterval(runTick, TICK_MS)
      return runTick()
    },
    stop() {
      clearInterval(interval)
      interval = null
      if (journal) pause()
    },
    status: () => ({
      running: !!journal,
      year: journal?.year ?? null,
      since: journal?.startedAt ?? null,
      days: journal ? Object.keys(journal.days).length : 0,
      tracked: [...trackedIds()],
      error: lastError,
    }),
  }
}
