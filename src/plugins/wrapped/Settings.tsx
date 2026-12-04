import React from 'react'
import { Field, Note } from '../../components/editor/Field'
import { ListEditor } from '../../components/editor/ListEditor'
import { useStore } from '../../store'
import { fmtLongDate } from '../../util'
import type { SettingsPanelProps } from '../types'
import type { JournalStatus, WrappedSettings } from './types'
import { useJournalStatus } from './useJournalStatus'

/** What the journal can record: each domain has its own daily totals. */
const TRACK_DOMAINS = ['binary_sensor', 'todo', 'light', 'lock', 'alarm_control_panel', 'climate', 'counter']

export function WrappedSettingsPanel({ settings, onChange, entities }: SettingsPanelProps<WrappedSettings>) {
  const { t, locale } = useStore()
  const status = useJournalStatus()
  const nameOf = (id: string) => entities.find((option) => option.id === id)?.name ?? id

  const describe = (s: JournalStatus) => {
    if (s.error) return t('wrapped.journal.error', { error: s.error })
    if (!s.running || !s.since) return t('wrapped.journal.starting')
    return t('wrapped.journal.running', { year: String(s.year), since: fmtLongDate(new Date(s.since), locale), count: s.days })
  }

  return (
    <div className="ed-fields">
      <Note>{t('wrapped.settings.hint')}</Note>
      <Note>{status ? describe(status) : t('wrapped.journal.saveFirst')}</Note>
      {status && (
        <Field label={t('wrapped.settings.tracked')}>
          <span className="wrapped-tracked">{status.tracked.map(nameOf).join(' · ') || t('wrapped.settings.nothingTracked')}</span>
        </Field>
      )}
      <Note>{t('wrapped.settings.trackHint')}</Note>
      <ListEditor rows={settings.track ?? []} domains={TRACK_DOMAINS} options={entities}
        onChange={(track) => onChange({ ...settings, track })} />
    </div>
  )
}
