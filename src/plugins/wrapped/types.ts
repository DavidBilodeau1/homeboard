import type { NamedEntity, PluginSettings } from '../../types'

export interface WrappedSettings extends PluginSettings {
  /** journaled on top of the dashboard's lists, lights, locks, alarm, thermostat and counters */
  track?: NamedEntity[]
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
