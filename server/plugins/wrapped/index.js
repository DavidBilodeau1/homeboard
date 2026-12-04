import express from 'express'
import { firstError, isNamedRows, isObject, isOptionalString } from '../../checks.js'
import immich, { immichFetch } from '../immich.js'
import { demoRecap } from './demo.js'
import { domainOf, SUPPORTED_DOMAINS } from './journal.js'
import { createRecapService } from './recapService.js'
import { createRecorder } from './recorder.js'

const DEMO = process.env.MOCK_WRAPPED === '1'
const OUTDOOR_SENSORS = ['temperature', 'air', 'pool']

let recorder = null

/** The router and the state watcher share one recorder. */
const recorderFor = (context) => (recorder ??= createRecorder({
  dir: context.dataDir,
  ha: context.ha,
  config: context.config,
  enabled: context.enabled,
}))

const isSupported = (row) => row.entity == null || SUPPORTED_DOMAINS.has(domainOf(row.entity))
const isWordList = (v) => v === undefined || (Array.isArray(v) && v.every((word) => typeof word === 'string'))
const isOutdoor = (v) => v === undefined || (isObject(v) && OUTDOOR_SENSORS.every((key) => isOptionalString(v[key])))

function wrappedRouter(context) {
  const recaps = createRecapService({
    ha: context.ha,
    haCommand: context.haCommand,
    immich: immich.service.configured ? immichFetch : null,
    config: context.config,
  })
  const router = express.Router()
  router.get('/journal', (_req, res) => res.json(recorderFor(context).status()))
  router.get('/recap/:year', async (req, res) => {
    const year = Number(req.params.year)
    if (!Number.isInteger(year) || year < 2000 || year > new Date().getFullYear()) return res.status(400).json({ error: 'year must be a past or current year' })
    if (DEMO) return res.json(demoRecap(year))
    try {
      res.json(await recaps.recap(year, { fresh: req.query.fresh === '1' }))
    } catch (e) {
      res.status(502).json({ error: e.message })
    }
  })
  return router
}

export default {
  id: 'wrapped',
  validate: (settings) => firstError([
    [isNamedRows(settings.track), 'track must be an array of { name, entity }'],
    [(settings.track ?? []).every(isSupported), `track entities must be in one of: ${[...SUPPORTED_DOMAINS].join(', ')}`],
    [isWordList(settings.hide), 'hide must be an array of words'],
    [isOutdoor(settings.outdoor), `outdoor must be { ${OUTDOOR_SENSORS.join(', ')} } sensor ids`],
    [settings.chip === undefined || typeof settings.chip === 'boolean', 'chip must be true or false'],
  ]),
  router: wrappedRouter,
  watch: (context) => recorderFor(context),
}
