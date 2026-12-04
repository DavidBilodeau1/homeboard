import express from 'express'
import { createServer } from 'http'
import path from 'path'
import { fileURLToPath } from 'url'
import { createAuth } from './auth.js'
import { createConfigStore } from './config.js'
import { haCommand, haFetch, haProxy, subscribeToStateChanges } from './homeAssistant.js'
import { createEntityFilter, createLiveUpdates } from './liveUpdates.js'
import { mockHaCommand, mockHaEvents, mockHaRouter } from './mock/homeAssistant.js'
import { photosRouter } from './photos.js'
import { PLUGINS, describeService, pluginStatus } from './plugins/index.js'
import { validateConfig } from './validate.js'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const env = process.env
const trimUrl = (url) => (url || '').replace(/\/+$/, '')

const PORT = Number(env.PORT || 8090)
const HA = { url: trimUrl(env.HA_URL), token: env.HA_TOKEN || '' }
const MOCK = env.MOCK === '1' || !HA.url || !HA.token
const PUBLIC_URL = trimUrl(env.PUBLIC_URL)
const AUTH_ENABLED = env.AUTH_ENABLED !== '0' && Boolean(PUBLIC_URL) && !MOCK
const EDITOR_ENABLED = env.EDITOR_ENABLED !== '0'
const PHOTOS_DIR = env.PHOTOS_DIR || path.join(__dirname, '../photos')
const DIST = path.join(__dirname, '../dist')

const configStore = createConfigStore(env.CONFIG_PATH || path.join(__dirname, '../config/config.json'))
const auth = createAuth({
  enabled: AUTH_ENABLED,
  haUrl: HA.url,
  publicUrl: PUBLIC_URL,
  secret: env.SESSION_SECRET,
  secretFile: path.join(configStore.dir, '.hb_session_secret'),
})

// read once per change, not on every Home Assistant event
let currentConfig = configStore.tryRead() ?? {}
configStore.onChange(() => { currentConfig = configStore.tryRead() ?? currentConfig })
const isEnabled = (id) => currentConfig.plugins?.[id]?.enabled === true

// in MOCK mode the demo HA answers on this server's own /api/ha (auth is off)
const ha = haFetch(MOCK ? { apiUrl: `http://127.0.0.1:${PORT}/api/ha` } : { apiUrl: `${HA.url}/api`, token: HA.token })
const command = MOCK ? mockHaCommand : haCommand(HA)

const app = express()
app.set('trust proxy', true)
app.use(express.json())
app.use(auth.router)
app.use('/api', auth.requireAuth)
app.use('/photos', auth.requireAuth)

app.get('/api/config', (_req, res) => {
  res.set('Cache-Control', 'no-store')
  try {
    res.json(configStore.read())
  } catch (e) {
    res.status(500).json({ error: `Cannot read config: ${e.message}` })
  }
})

app.put('/api/config', (req, res) => {
  if (!EDITOR_ENABLED) return res.status(403).json({ error: 'editor disabled (EDITOR_ENABLED=0)' })
  const error = validateConfig(req.body)
  if (error) return res.status(400).json({ error })
  try {
    configStore.write(req.body)
    res.json({ ok: true })
  } catch (e) {
    res.status(500).json({ error: `Cannot write config: ${e.message}` })
  }
})

app.get('/api/meta', (req, res) => res.json({
  editorEnabled: EDITOR_ENABLED,
  mock: MOCK,
  authEnabled: AUTH_ENABLED,
  user: auth.sessionUser(req),
  plugins: Object.fromEntries(PLUGINS.map((plugin) => [plugin.id, { available: pluginStatus(plugin, MOCK).available }])),
}))

const requireEnabled = (id) => (_req, res, next) =>
  configStore.isPluginEnabled(id) ? next() : res.status(404).json({ error: `plugin "${id}" is disabled` })

const pluginContext = (plugin) => ({
  mock: pluginStatus(plugin, MOCK).mocked,
  dataDir: configStore.dir,
  canWrite: EDITOR_ENABLED,
  settings: () => configStore.pluginSettings(plugin.id),
  config: () => currentConfig,
  enabled: () => isEnabled(plugin.id),
  ha,
  haCommand: command,
})

const servablePlugins = PLUGINS.filter((plugin) => pluginStatus(plugin, MOCK).available)
for (const plugin of servablePlugins.filter((p) => p.router)) {
  app.use(`/api/plugins/${plugin.id}`, requireEnabled(plugin.id), plugin.router(pluginContext(plugin)))
}

const photoSources = servablePlugins
  .filter((plugin) => plugin.photoSource)
  .map((plugin) => ({ id: plugin.id, source: plugin.photoSource(pluginContext(plugin)) }))
app.use(photosRouter({
  dir: PHOTOS_DIR,
  sources: () => photoSources.filter(({ id }) => configStore.isPluginEnabled(id)).map(({ source }) => source),
}))

app.use('/api/ha', MOCK ? mockHaRouter() : haProxy(HA))

app.use(express.static(DIST, { maxAge: '1h', index: false }))
app.get('*', (req, res) => {
  if (req.path.startsWith('/api')) return res.status(404).json({ error: 'not found' })
  res.sendFile(path.join(DIST, 'index.html'))
})

const server = createServer(app)
const live = createLiveUpdates(server, { isAuthorized: (req) => !!auth.sessionUser(req) })
const isRelevant = createEntityFilter(configStore)
const watchers = servablePlugins.filter((p) => p.watch).map((plugin) => ({ id: plugin.id, watcher: plugin.watch(pluginContext(plugin)) }))

/** Runs a plugin's watcher hook without letting its failure reach the HA connection or the shutdown. */
const guarded = (id, hook) => {
  try {
    hook()
  } catch (e) {
    console.warn(`[${id}] ${e.message}`)
  }
}

const onStateChanged = (entityId, newState) => {
  if (isRelevant(entityId)) live.broadcast(entityId)
  for (const { id, watcher } of watchers) {
    if (isEnabled(id)) guarded(id, () => watcher.onStateChange(entityId, newState))
  }
}

if (MOCK) mockHaEvents.on('state_changed', onStateChanged)
else subscribeToStateChanges(HA, onStateChanged)

const shutdown = () => {
  for (const { id, watcher } of watchers) guarded(id, () => watcher.stop())
  process.exit(0)
}
process.on('SIGTERM', shutdown)
process.on('SIGINT', shutdown)

server.listen(PORT, () => {
  console.log(`[homeboard] listening on :${PORT}${MOCK ? ' (MOCK mode)' : ` → ${HA.url}`}`)
  for (const plugin of PLUGINS.filter((p) => p.service)) console.log(`[homeboard] ${describeService(plugin, MOCK)}`)
  console.log(`[homeboard] auth ${AUTH_ENABLED ? `ENABLED via ${PUBLIC_URL}` : 'DISABLED (set PUBLIC_URL to enable)'}`)
  for (const { watcher } of watchers) watcher.start()
})
