import { CHAIN_ID_RE } from './vendor/transport.js'
import { idbPersist, persistentSlots, prepareServiceRoot, Service, simpleWalletKey, servePort,
  privateKeyToAccount } from './vendor/host.js'
import { chainLinks, rootCopy } from './links'
import { destination, permits } from './policy'

declare const ADMIN: string, IDENTITY: string
const get = (id: string) => document.getElementById(id)!
const report = (error: unknown) => { document.querySelector('[role=alert]')!.textContent = String(error) }
const broker = new SharedWorker('/broker.js').port
const store = idbPersist('mychain-browser-preview-v1')
const config = 'mychain-browser-preview-v1'
type Host = { root: string; operator: `0x${string}` }
const saved = (): Host | null => JSON.parse(localStorage.getItem(config) ?? 'null')

// The opener is an app on another origin. Never take the caller's identity
// from the URL. Bind the reply to this window, origin and one request.
function approve() {
  if (window.top !== window.self) throw Error('Open Local in its own tab.')
  const app = window.opener
  if (!app) throw Error('Open this page from Admin or Identity.')
  function receive(event: MessageEvent) {
    if (event.source !== app || ![ADMIN, IDENTITY].includes(event.origin) ||
        event.data?.type !== 'mychain-local-request') return
    removeEventListener('message', receive)
    const { uri, nonce } = event.data
    const { root, chain } = destination(uri)
    const reply = (message: string, ports: MessagePort[] = []) =>
      app.postMessage({ type: 'mychain-local-result', nonce, message }, event.origin, ports)
    if (root !== saved()?.root || event.origin !== (chain === 'root' ? ADMIN : IDENTITY)) {
      reply('Unknown host or app for this chain.')
      return
    }
    get('site').textContent = event.origin
    get('scope').textContent = chain === 'root'
      ? 'Access the entire browser host, including user and chain management. Root actions require a signing key.'
      : 'Use this personal chain, read the shared directory and root contracts, and submit signed root transactions for profile edits.'
    get('target').textContent = chain === 'root' ? root : chain
    get('approve').hidden = false
    get('deny').onclick = () => reply('Connection denied.')
    get('allow').onclick = () => {
      get('approve').hidden = true
      const { port1, port2 } = new MessageChannel()
      const timer = setTimeout(() => { port1.close(); reply('Open the Local manager tab first.') }, 5000)
      port1.onmessage = e => {
        clearTimeout(timer)
        port1.close()
        reply(e.ports.length ? '' : e.data || 'Host unavailable.', [...e.ports])
      }
      broker.postMessage({ uri, origin: event.origin }, [port2])
    }
  }
  addEventListener('message', receive)
  const caller = new URLSearchParams(location.search).get('app')
  if (caller === ADMIN || caller === IDENTITY) app.postMessage('mychain-local-ready', caller)
}

async function runHost(initial: Host, seed?: string) {
  const slots = await persistentSlots(store, () => '/sql-wasm.wasm')
  const wasm = new Uint8Array(await (await fetch('/revm.wasm')).arrayBuffer())
  const { root, operator } = initial
  const bootstrap = async () => {
    if (!seed) throw Error('Missing root storage. Clear the browser host to start over.')
    return prepareServiceRoot(privateKeyToAccount(await simpleWalletKey(seed)), root, wasm)
  }
  const service = await Service.start(slots, { wasm, hosted: { operator, bootstrap } })
  seed = undefined
  if (service.root !== root) throw Error('Unexpected root. Reset the preview storage.')
  localStorage.setItem(config, JSON.stringify(initial))
  const handle = service.handle()
  const links = chainLinks(root, IDENTITY, await slots.list())
  const sessions = new Set<() => void>()
  const list = get('sessions')
  const empty = () => { if (!sessions.size) list.textContent = 'No active connections.' }
  empty()
  broker.onmessage = async ({ data, ports: [reply] }) => {
    const dest = destination(data.uri)
    if (dest.root !== root || data.origin !== (dest.chain === 'root' ? ADMIN : IDENTITY)) {
      reply.postMessage(null)
      return
    }
    // Resolve an approved alias once and pin its ID for this grant.
    const alias = dest.chain !== 'root' && !CHAIN_ID_RE.test(dest.chain) ? '/c/' + dest.chain : ''
    let chain = dest.chain
    if (alias) {
      const response = await handle(new Request(new URL(alias, dest.origin)))
      const record = response.ok ? await response.json() as { id?: string } : undefined
      if (!record?.id || !CHAIN_ID_RE.test(record.id) || record.id === root) {
        reply.postMessage('Unknown personal chain. Check the alias or use the permanent URL.')
        return
      }
      chain = record.id
    }
    const { port1, port2 } = new MessageChannel()
    const row = document.createElement('div')
    const revoke = document.createElement('button')
    revoke.textContent = 'Revoke'
    const expiresAtMs = Date.now() + 30 * 60_000
    const session = servePort(port1, async request => {
      if (alias && request.method === 'GET' && new URL(request.url).pathname === alias)
        return Response.json({ id: chain })
      if (!permits(request, root, chain)) return new Response(null, { status: 403 })
      const result = await handle(request)
      if (chain === 'root' && request.method === 'GET' && result.ok &&
          new URL(request.url).pathname === '/chains/' + root + '/inventory') {
        try { links.update(await result.clone().json()) } catch (error) { report(error) }
      }
      return result
    }, {
      expiresAtMs, activity: event => {
        if (event === 'closed') { sessions.delete(session.close); row.remove(); empty() }
      },
    })
    if (!sessions.size) list.replaceChildren()
    sessions.add(session.close)
    revoke.onclick = session.close
    row.append(data.origin + ' · ' + chain, revoke)
    list.append(row)
    reply.postMessage('approved', [port2])
    reply.close()
  }
  broker.postMessage('register')
  get('root').textContent = root
  const admin = new URL(ADMIN)
  const rootURL = 'https://' + root + '.browser.invalid/c/root'
  admin.searchParams.set('chainURL', rootURL)
  rootCopy(rootURL)
  get('admin').setAttribute('href', admin.href)
  get('identity').setAttribute('href', IDENTITY)
  get('create').hidden = true
  get('active').hidden = false
  const revokeAll = () => { for (const close of sessions) close() }
  addEventListener('pagehide', revokeAll)
  get('clear').onclick = async () => {
    if (!confirm('Permanently delete this browser root and all its user chains?')) return
    broker.close()
    revokeAll()
    await service.close()
    for (const id of await store.list()) await store.remove(id)
    links.clear()
    localStorage.removeItem(config)
    location.reload()
  }
}

async function main() {
  if (location.pathname === '/approve/' || location.pathname === '/approve') return approve()
  await navigator.locks.request(config, { ifAvailable: true }, async lock => {
    if (!lock) throw Error('The Local manager is already open in another tab.')
    const existing = saved()
    if (existing) await runHost(existing)
    else get('create').onsubmit = async event => {
      event.preventDefault()
      const input = get('seed') as HTMLInputElement
      if (input.disabled) return
      const seed = input.value
      input.value = ''
      input.disabled = true
      try {
        const operator = privateKeyToAccount(await simpleWalletKey(seed)).address
        await runHost({ root: crypto.randomUUID(), operator }, seed)
      } catch (error) { report(error); input.disabled = false }
    }
    get('manage').hidden = false
    await new Promise(() => {})
  })
}
main().catch(report)
