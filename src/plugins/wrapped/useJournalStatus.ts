import { useEffect, useState } from 'react'
import { getJson, pluginUrl } from '../../api'
import type { JournalStatus } from './types'

const POLL_MS = 60_000

/** The journal's state; null while the plugin isn't saved as enabled yet. */
export function useJournalStatus(): JournalStatus | null {
  const [status, setStatus] = useState<JournalStatus | null>(null)
  useEffect(() => {
    const load = () => getJson<JournalStatus>(pluginUrl('wrapped', 'journal')).then(setStatus, () => setStatus(null))
    load()
    const timer = setInterval(load, POLL_MS)
    return () => clearInterval(timer)
  }, [])
  return status
}
