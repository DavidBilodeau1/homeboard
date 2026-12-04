import { calendarStats, mealStats, outdoorStats, photoStats } from './recap.js'

const CACHE_MS = 60 * 60_000
const IMMICH_PAGE = 1000
const IMMICH_MAX_PAGES = 30
const DEFAULT_AIR_THRESHOLD = 50

const assigned = (rows) => (Array.isArray(rows) ? rows.map((row) => row?.entity).filter(Boolean) : [])

/** UTC bounds a day wider than the year, so every local day of it is inside; builders keep the year's own days. */
const bounds = (year) => ({ start: `${year - 1}-12-31T00:00:00.000Z`, end: `${year + 1}-01-02T00:00:00.000Z` })

/**
 * Gathers a year's recap from Home Assistant and Immich, at most once an hour.
 * A source that fails leaves its section out and says why in `errors`, so one outage never hides the rest.
 */
export function createRecapService({ ha, haCommand, immich, config, now = () => new Date(), log = console }) {
  const cache = new Map()

  async function haJson(apiPath, init) {
    const r = await ha(apiPath, init)
    if (!r.ok) throw new Error(`Home Assistant ${apiPath.split('?')[0]}: HTTP ${r.status}`)
    return r.json()
  }

  async function loadCalendar(year, timeZone, cfg, settings) {
    const { start, end } = bounds(year)
    const lists = await Promise.all(assigned(cfg.calendars).map((id) =>
      haJson(`/calendars/${id}?start=${encodeURIComponent(start)}&end=${encodeURIComponent(end)}`)))
    return calendarStats(lists.flat(), { year, timeZone, hide: settings.hide ?? [] })
  }

  async function loadMeals(year, timeZone, cfg) {
    const ids = assigned(cfg.meals)
    if (!ids.length) return null
    const res = await haJson('/services/todo/get_items?return_response', {
      method: 'POST',
      body: JSON.stringify({ entity_id: ids, status: 'completed' }),
    })
    const items = Object.values(res.service_response ?? {}).flatMap((list) => list.items ?? [])
    return mealStats(items, { year, timeZone })
  }

  async function loadOutdoor(year, timeZone, cfg, settings) {
    const sensors = Object.entries(settings.outdoor ?? {}).filter(([, id]) => id)
    if (!sensors.length) return null
    const ids = sensors.map(([, id]) => id)
    const { start, end } = bounds(year)
    const [stats, metadata] = await Promise.all([
      haCommand({ type: 'recorder/statistics_during_period', start_time: start, end_time: end, statistic_ids: ids, period: 'day', types: ['mean', 'min', 'max'] }),
      haCommand({ type: 'recorder/get_statistics_metadata', statistic_ids: ids }),
    ])
    const unitOf = Object.fromEntries(metadata.map((m) => [m.statistic_id, m.statistics_unit_of_measurement]))
    const series = Object.fromEntries(sensors.map(([name, id]) => [name, { rows: stats[id] ?? [], unit: unitOf[id] }]))
    const airThreshold = cfg.plugins?.airQuality?.safeMax ?? DEFAULT_AIR_THRESHOLD
    return outdoorStats(series, { year, timeZone, airThreshold })
  }

  async function loadPhotos(year, cfg) {
    if (!immich || cfg.plugins?.immich?.enabled !== true) return null
    const { start, end } = bounds(year)
    const assets = []
    for (let page = 1; page && page <= IMMICH_MAX_PAGES;) {
      const r = await immich('/search/metadata', {
        method: 'POST',
        // the timeline's own photos: no Live Photo motion clips, no archive
        body: JSON.stringify({ takenAfter: start, takenBefore: end, visibility: 'timeline', withExif: true, size: IMMICH_PAGE, page }),
      })
      if (!r.ok) throw new Error(`Immich search: HTTP ${r.status}`)
      const { assets: found } = await r.json()
      assets.push(...(found?.items ?? []))
      page = found?.nextPage ? Number(found.nextPage) : null
    }
    const stats = photoStats(assets, { year })
    if (!stats) return null
    // pictures go through the Immich plugin's proxy, which keeps the API key on the server
    const { ids, ...busiestDay } = stats.busiestDay
    return { ...stats, busiestDay: { ...busiestDay, urls: ids.map((id) => `/api/plugins/immich/assets/${id}`) } }
  }

  async function build(year) {
    const cfg = config()
    const settings = cfg.plugins?.wrapped ?? {}
    const timeZone = (await haJson('/config')).time_zone || Intl.DateTimeFormat().resolvedOptions().timeZone
    const errors = {}
    const section = async (name, load) => {
      try {
        return await load()
      } catch (e) {
        errors[name] = e.message
        log.warn(`[wrapped] ${year} ${name}: ${e.message}`)
        return null
      }
    }
    const [calendar, meals, outdoor, photos] = await Promise.all([
      section('calendar', () => loadCalendar(year, timeZone, cfg, settings)),
      section('meals', () => loadMeals(year, timeZone, cfg)),
      section('outdoor', () => loadOutdoor(year, timeZone, cfg, settings)),
      section('photos', () => loadPhotos(year, cfg)),
    ])
    return { year, generatedAt: now().toISOString(), calendar, photos, outdoor, meals, errors }
  }

  return {
    /** The recap for `year`; `fresh` skips the hour-long cache, after a settings change. */
    async recap(year, { fresh = false } = {}) {
      const cached = cache.get(year)
      if (!fresh && cached && now().getTime() - cached.at < CACHE_MS) return cached.value
      const value = await build(year)
      cache.set(year, { at: now().getTime(), value })
      return value
    },
  }
}
