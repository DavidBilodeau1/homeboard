import React, { useState } from 'react'
import { EntitySelect } from '../../components/editor/EntitySelect'
import { Field, Note } from '../../components/editor/Field'
import { ListEditor } from '../../components/editor/ListEditor'
import { useStore } from '../../store'
import { fmtLongDate } from '../../util'
import type { SettingsPanelProps } from '../types'
import { recapYear } from './recapYear'
import type { JournalStatus, WrappedSettings } from './types'
import { useJournalStatus } from './useJournalStatus'
import { WrappedStory } from './WrappedStory'

/** What the journal can record: each domain has its own daily totals. */
const TRACK_DOMAINS = ['binary_sensor', 'todo', 'light', 'lock', 'alarm_control_panel', 'climate', 'counter']
const OUTDOOR_SENSORS = ['temperature', 'air', 'pool'] as const

const words = (text: string) => text.split(',').map((word) => word.trim()).filter(Boolean)

export function WrappedSettingsPanel({ settings, onChange, entities }: SettingsPanelProps<WrappedSettings>) {
  const { t, locale } = useStore()
  const status = useJournalStatus()
  const [hideText, setHideText] = useState((settings.hide ?? []).join(', '))
  const [previewing, setPreviewing] = useState(false)
  const year = recapYear(new Date())
  const nameOf = (id: string) => entities.find((option) => option.id === id)?.name ?? id
  const set = (change: Partial<WrappedSettings>) => onChange({ ...settings, ...change })

  const describe = (s: JournalStatus) => {
    if (s.error) return t('wrapped.journal.error', { error: s.error })
    if (!s.running || !s.since) return t('wrapped.journal.starting')
    return t('wrapped.journal.running', { year: String(s.year), since: fmtLongDate(new Date(s.since), locale), count: s.days })
  }

  return (
    <div className="ed-fields">
      <p className="ed-subtitle">{t('wrapped.settings.recapTitle', { year })}</p>
      <Note>{t('wrapped.settings.recapHint')}</Note>
      <Field label={t('wrapped.settings.hide')}>
        <input className="ed-input" value={hideText} placeholder={t('wrapped.settings.hidePlaceholder')}
          onChange={(e) => {
            setHideText(e.target.value)
            const hide = words(e.target.value)
            set({ hide: hide.length ? hide : undefined })
          }} />
      </Field>
      <Note>{t('wrapped.settings.hideHint')}</Note>
      <Note>{t('wrapped.settings.outdoorHint')}</Note>
      {OUTDOOR_SENSORS.map((key) => (
        <Field key={key} label={t(`wrapped.settings.outdoor.${key}`)}>
          <EntitySelect value={settings.outdoor?.[key]} domains={['sensor']} options={entities}
            onChange={(entity) => set({ outdoor: { ...settings.outdoor, [key]: entity ?? undefined } })} />
        </Field>
      ))}
      <label className={`ed-check${settings.chip ? ' on' : ''}`}>
        <input type="checkbox" checked={settings.chip ?? false} onChange={(e) => set({ chip: e.target.checked || undefined })} />
        {t('wrapped.settings.chip')}
      </label>
      <Note>{t('wrapped.settings.previewHint')}</Note>
      {status && <button className="ed-add" onClick={() => setPreviewing(true)}>{t('wrapped.settings.preview', { year })}</button>}
      {previewing && <WrappedStory year={year} fresh onClose={() => setPreviewing(false)} />}

      <p className="ed-subtitle">{t('wrapped.settings.journalTitle')}</p>
      <Note>{t('wrapped.settings.hint')}</Note>
      <Note>{status ? describe(status) : t('wrapped.journal.saveFirst')}</Note>
      {status && (
        <Field label={t('wrapped.settings.tracked')}>
          <span className="wrapped-tracked">{status.tracked.map(nameOf).join(' · ') || t('wrapped.settings.nothingTracked')}</span>
        </Field>
      )}
      <Note>{t('wrapped.settings.trackHint')}</Note>
      <ListEditor rows={settings.track ?? []} domains={TRACK_DOMAINS} options={entities}
        onChange={(track) => set({ track })} />
    </div>
  )
}
