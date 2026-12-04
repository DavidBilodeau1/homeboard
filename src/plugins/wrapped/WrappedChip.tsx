import React, { useState } from 'react'
import { useStore } from '../../store'
import { usePluginSettings } from '../settings'
import { inChipWindow, recapYear } from './recapYear'
import type { WrappedSettings } from './types'
import { WrappedStory } from './WrappedStory'

const hiddenKey = (year: number) => `homeboard.wrapped.hidden.${year}`

/** A phone-only header chip in December and January that opens the year's recap; each phone can hide it. */
export function WrappedChip() {
  const { t } = useStore()
  const settings = usePluginSettings<WrappedSettings>('wrapped')
  const now = new Date()
  const year = recapYear(now)
  const [hidden, setHidden] = useState(() => localStorage.getItem(hiddenKey(year)) === '1')
  const [open, setOpen] = useState(false)
  if (!settings.chip || !inChipWindow(now) || hidden) return null

  const hide = () => {
    localStorage.setItem(hiddenKey(year), '1')
    setOpen(false)
    setHidden(true)
  }
  return (
    <>
      <button className="tb-wrapped" onClick={() => setOpen(true)}>{t('wrapped.chip', { year })}</button>
      {open && <WrappedStory year={year} onClose={() => setOpen(false)} onHideChip={hide} />}
    </>
  )
}
