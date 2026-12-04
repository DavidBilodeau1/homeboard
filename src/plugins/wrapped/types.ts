import type { NamedEntity, PluginSettings } from '../../types'

export interface WrappedSettings extends PluginSettings {
  /** journaled on top of the dashboard's lists, lights, locks, alarm, thermostat and counters */
  track?: NamedEntity[]
  /** calendar titles holding one of these words never appear in the recap */
  hide?: string[]
  /** sensors with long-term statistics for the outdoor slide */
  outdoor?: { temperature?: string; air?: string; pool?: string }
  /** show the recap chip in phones' header in December and January */
  chip?: boolean
}

export interface JournalStatus {
  running: boolean
  year: number | null
  /** when this year's journal started */
  since: string | null
  /** days with something recorded */
  days: number
  tracked: string[]
  error: string | null
}

/** A local day, `YYYY-MM-DD`. */
type Day = string

export interface DayValue {
  value: number
  day: Day
}

export interface CalendarRecap {
  total: number
  /** events per month, January first */
  months: number[]
  /** events per weekday, Sunday first */
  weekdays: number[]
  busiestMonth: number
  busiestWeekday: number
  busiestDay: { day: Day; count: number }
  top: { title: string; count: number }[]
  trips: { title: string; days: number; start: Day }[]
}

export interface PhotosRecap {
  total: number
  days: number
  busiestMonth: number
  busiestDay: { day: Day; count: number; urls: string[] }
  cities: { count: number; top: string[] }
}

export interface OutdoorRecap {
  /** first day with statistics */
  from: Day
  temperature: { hottest: DayValue | null; coldest: DayValue | null } | null
  pool: { warmest: DayValue | null } | null
  air: { worst: DayValue | null; badDays: number; threshold: number } | null
}

export interface MealsRecap {
  total: number
  distinct: number
  from: Day
  busiestMonth: number
  top: { name: string; count: number }[]
}

export interface Recap {
  year: number
  generatedAt: string
  calendar: CalendarRecap | null
  photos: PhotosRecap | null
  outdoor: OutdoorRecap | null
  meals: MealsRecap | null
  /** why a section is missing, by section */
  errors: Record<string, string>
}
