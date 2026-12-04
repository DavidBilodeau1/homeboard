import { useEffect, useState } from 'react'
import { getJson, pluginUrl } from '../../api'
import type { Recap } from './types'

export interface RecapState {
  recap: Recap | null
  error: string | null
}

/** The server takes a few seconds the first time (it reads the whole year), then answers from its cache. */
export function useRecap(year: number, fresh = false): RecapState {
  const [state, setState] = useState<RecapState>({ recap: null, error: null })
  useEffect(() => {
    let current = true
    getJson<Recap>(pluginUrl('wrapped', `recap/${year}${fresh ? '?fresh=1' : ''}`)).then(
      (recap) => current && setState({ recap, error: null }),
      (e: Error) => current && setState({ recap: null, error: e.message }),
    )
    return () => { current = false }
  }, [year, fresh])
  return state
}
