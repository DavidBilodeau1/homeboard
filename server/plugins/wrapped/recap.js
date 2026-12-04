import { localTime } from './journal.js'

/**
 * Builds a year's recap from what Home Assistant and Immich already keep: the calendars, the meal lists'
 * checked items, the long-term statistics of a few outdoor sensors, and the photo library.
 * Every builder is pure and returns null when it has nothing to show, so its slide is skipped.
 */

const TOP_COUNT = 5
/** A title must come back this often to make the top list, so one-off appointments never show. */
const MIN_REPEATS = 3
const MOSAIC_SIZE = 6
/** No pool or outdoor reading in °C gets this high: such a series is Fahrenheit labelled as Celsius. */
const FAHRENHEIT_HINT = 50

const fold = (text) => (text ?? '').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().trim()

/** Whether a title contains one of the words to hide; accents and case don't matter. */
export const isHidden = (title, hide = []) => {
  const folded = fold(title)
  return hide.some((word) => fold(word) && folded.includes(fold(word)))
}

const inYear = (day, year) => day?.startsWith(`${year}-`)
const monthOf = (day) => Number(day.slice(5, 7)) - 1
const weekdayOf = (day) => new Date(`${day}T12:00:00Z`).getUTCDay()
const indexOfMax = (values) => values.reduce((best, value, i) => (value > values[best] ? i : best), 0)

function perMonth(days) {
  const months = Array(12).fill(0)
  for (const day of days) months[monthOf(day)]++
  return months
}

/** Counts by folded name, keeping the first spelling met for display. */
function tally(names) {
  const counts = new Map()
  for (const name of names) {
    const key = fold(name)
    if (!key) continue
    const entry = counts.get(key) ?? { name: name.trim(), count: 0 }
    entry.count++
    counts.set(key, entry)
  }
  return [...counts.values()].sort((a, b) => b.count - a.count)
}

const eventDay = (event, timeZone) => event.start?.date ?? (event.start?.dateTime && localTime(new Date(event.start.dateTime), timeZone).day)

const spanDays = (event) => event.start?.date && event.end?.date
  ? Math.round((Date.parse(event.end.date) - Date.parse(event.start.date)) / 86_400_000)
  : 0

export function calendarStats(events, { year, timeZone, hide = [] }) {
  const dated = events.map((event) => ({ event, day: eventDay(event, timeZone) })).filter(({ day }) => inYear(day, year))
  if (!dated.length) return null
  const days = dated.map(({ day }) => day)
  const months = perMonth(days)
  const weekdays = Array(7).fill(0)
  for (const day of days) weekdays[weekdayOf(day)]++
  const [busiestDay] = tally(days)

  const shown = dated.filter(({ event }) => !isHidden(event.summary, hide))
  const top = tally(shown.map(({ event }) => event.summary)).filter(({ count }) => count >= MIN_REPEATS).slice(0, TOP_COUNT)
    .map(({ name, count }) => ({ title: name, count }))
  // the same stay can sit in two calendars
  const stays = new Map()
  for (const { event, day } of shown) {
    const days = spanDays(event)
    if (days >= 2) stays.set(`${fold(event.summary)}|${day}`, { title: event.summary.trim(), days, start: day })
  }
  const trips = [...stays.values()].sort((a, b) => b.days - a.days || a.start.localeCompare(b.start)).slice(0, 3)

  return {
    total: dated.length,
    months,
    weekdays,
    busiestMonth: indexOfMax(months),
    busiestWeekday: indexOfMax(weekdays),
    busiestDay: { day: busiestDay.name, count: busiestDay.count },
    top,
    trips,
  }
}

/** Meals checked off the menu during the year, from the lists' completion dates. */
export function mealStats(items, { year, timeZone }) {
  const meals = items
    .filter((item) => item.status === 'completed' && item.completed)
    .map((item) => ({ name: item.summary ?? '', day: localTime(new Date(item.completed), timeZone).day }))
    .filter(({ day }) => inYear(day, year))
  if (!meals.length) return null
  const counts = tally(meals.map(({ name }) => name))
  const months = perMonth(meals.map(({ day }) => day))
  return {
    total: meals.length,
    distinct: counts.length,
    from: meals.map(({ day }) => day).sort()[0],
    busiestMonth: indexOfMax(months),
    top: counts.filter(({ count }) => count >= 2).slice(0, TOP_COUNT),
  }
}

/**
 * Photos and videos taken during the year, from Immich assets with their wall-clock `localDateTime`.
 * The busiest day comes with a few of its pictures for a mosaic.
 */
export function photoStats(assets, { year }) {
  const dated = assets.map((asset) => ({ asset, day: asset.localDateTime?.slice(0, 10) })).filter(({ day }) => inYear(day, year))
  if (!dated.length) return null
  const byDay = tally(dated.map(({ day }) => day))
  const busiest = byDay[0].name
  const months = perMonth(dated.map(({ day }) => day))
  const cities = tally(dated.map(({ asset }) => asset.exifInfo?.city).filter(Boolean))
  return {
    total: dated.length,
    days: byDay.length,
    busiestMonth: indexOfMax(months),
    busiestDay: {
      day: busiest,
      count: byDay[0].count,
      ids: dated.filter(({ asset, day }) => day === busiest && asset.type === 'IMAGE').slice(0, MOSAIC_SIZE).map(({ asset }) => asset.id),
    },
    cities: { count: cities.length, top: cities.slice(0, 3).map(({ name }) => name) },
  }
}

const toCelsius = (f) => (f - 32) * 5 / 9
const round1 = (n) => Math.round(n * 10) / 10

/** Daily rows `{ start, mean, min, max }` in °C, converting a Fahrenheit series however it is labelled. */
function inCelsius(rows, unit) {
  const means = rows.map((row) => row.mean).filter(Number.isFinite).sort((a, b) => a - b)
  const fahrenheit = unit === '°F' || (means.length > 0 && means[Math.floor(means.length / 2)] > FAHRENHEIT_HINT)
  if (!fahrenheit) return rows
  return rows.map((row) => ({ ...row, mean: toCelsius(row.mean), min: toCelsius(row.min), max: toCelsius(row.max) }))
}

function extreme(rows, key, pick, timeZone) {
  const valid = rows.filter((row) => Number.isFinite(row[key]))
  if (!valid.length) return null
  const best = valid.reduce((a, b) => (pick(b[key], a[key]) ? b : a))
  return { value: round1(best[key]), day: localTime(new Date(best.start), timeZone).day }
}

/**
 * Hottest and coldest days, the pool's warmest, and the days the air was bad, from long-term statistics.
 * `series` maps temperature/pool/air to `{ rows, unit }`; statistics only exist since each sensor got them.
 */
export function outdoorStats(series, { year, timeZone, airThreshold }) {
  const rowsOf = (name) => (series[name]?.rows ?? []).filter((row) => inYear(localTime(new Date(row.start), timeZone).day, year))
  const temperatureRows = inCelsius(rowsOf('temperature'), series.temperature?.unit)
  const poolRows = inCelsius(rowsOf('pool'), series.pool?.unit)
  const airRows = rowsOf('air')
  const firstDay = [temperatureRows, poolRows, airRows].flat().map((row) => localTime(new Date(row.start), timeZone).day).sort()[0]

  const temperature = temperatureRows.length
    ? { hottest: extreme(temperatureRows, 'max', (a, b) => a > b, timeZone), coldest: extreme(temperatureRows, 'min', (a, b) => a < b, timeZone) }
    : null
  const pool = poolRows.length ? { warmest: extreme(poolRows, 'max', (a, b) => a > b, timeZone) } : null
  const air = airRows.length
    ? { worst: extreme(airRows, 'max', (a, b) => a > b, timeZone), badDays: airRows.filter((row) => row.max > airThreshold).length, threshold: airThreshold }
    : null
  if (!temperature && !pool && !air) return null
  return { from: firstDay, temperature, pool, air }
}
