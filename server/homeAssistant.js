import { WebSocket } from 'ws'

const RECONNECT_MS = 5000
const KEEPALIVE_MS = 30_000
const COMMAND_TIMEOUT_MS = 30_000

/** Forwards `/api/ha/*` to HA's REST API with the server-held token. */
export function haProxy({ url, token }) {
  return async (req, res) => {
    const init = {
      method: req.method,
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    }
    if (!['GET', 'HEAD'].includes(req.method)) init.body = JSON.stringify(req.body ?? {})
    try {
      const r = await fetch(`${url}/api${req.url}`, init)
      // buffered rather than as text so binary bodies (camera_proxy JPEGs) survive
      const body = Buffer.from(await r.arrayBuffer())
      res.status(r.status).type(r.headers.get('content-type') || 'application/json').send(body)
    } catch (e) {
      res.status(502).json({ error: `HA proxy error: ${e.message}` })
    }
  }
}

/** fetch() against HA's REST API at `apiUrl` with the server-held token; `apiPath` is what follows /api. */
export const haFetch = ({ apiUrl, token }) => (apiPath, init = {}) => fetch(`${apiUrl}${apiPath}`, {
  ...init,
  headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json', ...init.headers },
})

/** Sends one websocket command (e.g. long-term statistics, which REST lacks) on a short-lived connection. */
export const haCommand = ({ url, token }) => (command) => new Promise((resolve, reject) => {
  const ha = new WebSocket(`${url.replace(/^http/, 'ws')}/api/websocket`)
  const finish = (settle, value) => {
    clearTimeout(timer)
    ha.terminate()
    settle(value)
  }
  const timer = setTimeout(() => finish(reject, new Error(`Home Assistant ${command.type}: timed out`)), COMMAND_TIMEOUT_MS)
  ha.on('message', (data) => {
    let message
    try { message = JSON.parse(data.toString()) } catch { return }
    if (message.type === 'auth_required') ha.send(JSON.stringify({ type: 'auth', access_token: token }))
    else if (message.type === 'auth_ok') ha.send(JSON.stringify({ id: 1, ...command }))
    else if (message.type === 'auth_invalid') finish(reject, new Error('Home Assistant websocket auth failed'))
    else if (message.type === 'result' && message.id === 1) {
      if (message.success) finish(resolve, message.result)
      else finish(reject, new Error(`Home Assistant ${command.type}: ${message.error?.message ?? 'failed'}`))
    }
  })
  ha.on('error', (e) => finish(reject, e))
})

/** Calls `onStateChanged(entityId, newState)` for every HA state change; reconnects forever. */
export function subscribeToStateChanges({ url, token }, onStateChanged) {
  const connect = () => {
    const ha = new WebSocket(`${url.replace(/^http/, 'ws')}/api/websocket`)
    let nextId = 1
    let keepalive = null
    const send = (message) => ha.send(JSON.stringify({ id: nextId++, ...message }))

    const handlers = {
      auth_required: () => ha.send(JSON.stringify({ type: 'auth', access_token: token })),
      auth_ok: () => {
        console.log('[homeboard] HA websocket connected')
        send({ type: 'subscribe_events', event_type: 'state_changed' })
        // reverse proxies drop idle websockets
        keepalive = setInterval(() => ha.readyState === WebSocket.OPEN && send({ type: 'ping' }), KEEPALIVE_MS)
      },
      auth_invalid: () => {
        console.error('[homeboard] HA websocket auth failed — check HA_TOKEN')
        ha.close()
      },
      event: (message) => onStateChanged(message.event?.data?.entity_id ?? '', message.event?.data?.new_state),
    }

    ha.on('message', (data) => {
      let message
      try { message = JSON.parse(data.toString()) } catch { return }
      handlers[message.type]?.(message)
    })
    ha.on('close', () => {
      clearInterval(keepalive)
      console.warn(`[homeboard] HA websocket closed, reconnecting in ${RECONNECT_MS / 1000}s`)
      setTimeout(connect, RECONNECT_MS)
    })
    ha.on('error', (e) => {
      console.warn(`[homeboard] HA websocket error: ${e.code ?? e.message ?? e}`)
      ha.terminate()
    })
  }
  connect()
}
