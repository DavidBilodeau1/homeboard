import express from 'express'
import { firstError, isNamedRows } from '../../checks.js'
import { domainOf, SUPPORTED_DOMAINS } from './journal.js'
import { createRecorder } from './recorder.js'

let recorder = null

/** The router and the state watcher share one recorder. */
const recorderFor = (context) => (recorder ??= createRecorder({
  dir: context.dataDir,
  ha: context.ha,
  config: context.config,
  enabled: context.enabled,
}))

const isSupported = (row) => row.entity == null || SUPPORTED_DOMAINS.has(domainOf(row.entity))

export default {
  id: 'wrapped',
  validate: (settings) => firstError([
    [isNamedRows(settings.track), 'track must be an array of { name, entity }'],
    [(settings.track ?? []).every(isSupported), `track entities must be in one of: ${[...SUPPORTED_DOMAINS].join(', ')}`],
  ]),
  router: (context) => {
    const router = express.Router()
    router.get('/journal', (_req, res) => res.json(recorderFor(context).status()))
    return router
  },
  watch: (context) => recorderFor(context),
}
