import { CHAIN_ID_RE } from './vendor/transport.js'
import { idbPersist, persistentSlots, prepareServiceRoot, Service, simpleWalletKey, servePort,
  privateKeyToAccount } from './vendor/host.js'
import { chainLinks, clearLinks } from './links'
import { destination, permits, permitsCredentials, permitsLabs } from './policy'

declare const ADMIN: string, IDENTITY: string, LABS: string, CREDENTIALS: string
const credentials = (site: string) => !!CREDENTIALS && site === CREDENTIALS
const knownApp = (site: string) => [ADMIN, IDENTITY, LABS].includes(site) || credentials(site)
const allowedApp = (site: string, chain: string) =>
  credentials(site) || site === LABS || site === (chain === 'root' ? ADMIN : IDENTITY)
const get = (id: string) => document.getElementById(id)!
const report = (error: unknown) => { document.querySelector('[role=alert]')!.textContent = String(error) }
const broker = new SharedWorker('/broker.js').port
const config = 'mychain-browser-preview-v1'
type Root = { root: string; operator: `0x${string}`; name?: string }
type Host = Root & { stopped?: boolean; chains?: Root[] }
function storage(host: Root) {
  // Preserve the original manager's database and lock names.
  if (!host.name) return idbPersist(config)
  const lockNamespace = config + ':' + host.root
  return { ...idbPersist(lockNamespace), lockNamespace }
}
async function erase(host: Root) {
  const store = storage(host)
  for (const id of await store.list()) await store.remove(id)
  clearLinks(host.root)
}
const saved = (): Host | null => JSON.parse(localStorage.getItem(config) ?? 'null')

// The opener is an app on another origin. Never take the caller's identity
// from the URL. Bind the reply to this window, origin and one request.
function approve() {
  if (window.top !== window.self) throw Error('Open Local in its own tab.')
  const app = window.opener
  if (!app) throw Error('Open this page from a supported MyChain app.')
  function receive(event: MessageEvent) {
    if (event.source !== app || !knownApp(event.origin) ||
        event.data?.type !== 'mychain-local-request') return
    removeEventListener('message', receive)
    const { uri, nonce } = event.data
    const { root, chain } = destination(uri)
    const reply = (message: string, ports: MessagePort[] = []) =>
      app.postMessage({ type: 'mychain-local-result', nonce, message }, event.origin, ports)
    const host = saved()
    if (!host || (root !== host.root && !host.chains?.some(item => item.root === root)) || !allowedApp(event.origin, chain)) {
      reply('Unknown host or app for this chain.')
      return
    }
    if (host.stopped) {
      reply('Host stopped. Start it in Local and reconnect.')
      return
    }
    get('site').textContent = event.origin
    get('scope').textContent = credentials(event.origin)
      ? 'Read this chain and submit signed transactions to install and issue credentials.'
      : event.origin === LABS
      ? 'Read this chain and submit signed transactions from Studio.'
      : chain === 'root'
      ? 'Access this root, including user and chain management. Root actions require a signing key.'
      : 'Read this chain and submit signed changes, including access changes. Identity can also read its deployment list and balance and create chains. Each new chain costs one deploy token.'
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
  const caller = new URLSearchParams(location.search).get('app') ?? ''
  if (knownApp(caller)) app.postMessage('mychain-local-ready', caller)
}

async function runHost(initial: Host, seed?: string) {
  const wasm = new Uint8Array(await (await fetch('/revm.wasm')).arrayBuffer())
  // Each development root has its own slot namespace and hosted admission policy.
  async function open(host: Root, code?: string) {
    const slots = await persistentSlots(storage(host), () => '/sql-wasm.wasm')
    const { root, operator, name } = host
    const bootstrap = async () => {
      if (!code) throw Error('Missing root storage. Clear the browser host to start over.')
      return prepareServiceRoot(privateKeyToAccount(await simpleWalletKey(code)), root, wasm)
    }
    const service = await Service.start(slots, { wasm, hosted: { operator, bootstrap } })
    code = undefined
    if (service.root !== root) throw Error('Unexpected root. Reset the preview storage.')
    return { root, name, service, handle: service.handle(), ids: await slots.list() }
  }
  const hosts = new Map<string, Awaited<ReturnType<typeof open>>>()
  const chains = initial.chains ?? []
  for (const host of [initial, ...chains]) {
    hosts.set(host.root, await open(host, seed))
    seed = undefined
  }
  const persist = (chains: Root[]) => localStorage.setItem(config, JSON.stringify({
    root: initial.root, operator: initial.operator, chains,
  }))
  persist(chains)
  const links = chainLinks(initial.root, ADMIN, IDENTITY, LABS, hosts, wasm)
  const dialog = get('new-chain') as HTMLDialogElement
  const form = get('create-chain') as HTMLFormElement
  const secret = get('chain-seed') as HTMLInputElement
  get('new').onclick = () => dialog.showModal()
  get('cancel').onclick = () => dialog.close()
  dialog.oncancel = event => { if (form.inert) event.preventDefault() }
  dialog.onclose = () => { form.reset(); get('create-error').textContent = '' }
  form.onsubmit = async event => {
    event.preventDefault()
    if (form.inert) return
    form.inert = true
    const name = (get('chain-name') as HTMLInputElement).value
    const code = secret.value
    secret.value = ''
    try {
      if (name === 'root' || chains.some(chain => chain.name === name)) throw Error('Choose a unique chain name.')
      if (!code.trim()) throw Error('Enter an access code.')
      const operator = privateKeyToAccount(await simpleWalletKey(code)).address
      const chain = { name, root: crypto.randomUUID(), operator }
      const instance = await open(chain, code)
      try { persist([...chains, chain]) }
      catch (error) { await instance.service.close(); await erase(chain); throw error }
      chains.push(chain)
      hosts.set(chain.root, instance)
      links.add(chain.root)
      dialog.close()
    } catch (error) { get('create-error').textContent = String(error) }
    finally { form.inert = false }
  }
  const sessions = new Set<() => void>()
  const list = get('sessions')
  const empty = () => { get('count').textContent = String(sessions.size); if (!sessions.size) list.textContent = 'No active connections.' }
  empty()
  let stopping = false
  broker.onmessage = async ({ data, ports: [reply] }) => {
    const dest = destination(data.uri)
    const target = hosts.get(dest.root)
    if (!target || !allowedApp(data.origin, dest.chain)) {
      reply.postMessage(null)
      return
    }
    const { root, handle } = target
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
    if (stopping) { reply.postMessage('Host stopped.'); return }
    const { port1, port2 } = new MessageChannel()
    const row = document.createElement('div')
    const revoke = document.createElement('button')
    revoke.textContent = 'Revoke'
    const expiresAtMs = Date.now() + 30 * 60_000
    // Only upload a chain after the service accepts its signed reservation on this port.
    const reserved = new Set<string>()
    const session = servePort(port1, async request => {
      const path = new URL(request.url).pathname
      if (data.origin === LABS || credentials(data.origin)) {
        const allowed = credentials(data.origin) ? permitsCredentials : permitsLabs
        if (alias && request.method === 'GET' && path === alias) return Response.json({ id: chain })
        if (!allowed(request, chain === 'root' ? root : chain)) return new Response(null, { status: 403 })
        return handle(request)
      }
      if (chain !== 'root' && request.method === 'POST') {
        if (path === '/chains/' + root + '/deployment') {
          const result = await handle(request)
          if (result.ok) {
            const { id } = await result.clone().json()
            if (CHAIN_ID_RE.test(id) && id !== root) reserved.add(id)
          }
          return result
        }
        const upload = /^\/chains\/([^/]+)\/adopt(?:\/(blocks|done))?$/.exec(path)
        if (upload && reserved.has(upload[1]!)) {
          const result = await handle(request)
          if (result.ok && upload[2] === 'done') reserved.delete(upload[1]!)
          return result
        }
      }
      if (alias && request.method === 'GET' && new URL(request.url).pathname === alias)
        return Response.json({ id: chain })
      if (!permits(request, root, chain)) return new Response(null, { status: 403 })
      const result = await handle(request)
      if (chain !== 'root' && request.method === 'GET' && result.ok && path === '/chains/' + root + '/identity' &&
          new URL(request.url).searchParams.get('deployments') === '1') {
        try { links.personal(root, (await result.clone().json()).chains) } catch (error) { report(error) }
      }
      if (chain === 'root' && request.method === 'GET' && result.ok &&
          new URL(request.url).pathname === '/chains/' + root + '/inventory') {
        try { links.update(root, await result.clone().json()) } catch (error) { report(error) }
      }
      return result
    }, {
      expiresAtMs, activity: event => {
        if (event === 'closed') { sessions.delete(session.close); row.remove(); empty() }
      },
    })
    if (!sessions.size) list.replaceChildren()
    sessions.add(session.close)
    empty()
    revoke.onclick = session.close
    row.append(data.origin + ' · ' + (target.name ?? 'Root') + ' · ' + chain, revoke)
    list.append(row)
    reply.postMessage('approved', [port2])
    reply.close()
  }
  broker.postMessage('register')
  get('saved').hidden = true
  get('clear').hidden = false
  get('state').textContent = 'Running'
  get('state').classList.add('running')
  get('stop').hidden = false
  get('identity').setAttribute('href', IDENTITY)
  get('create').hidden = true
  get('active').hidden = false
  const revokeAll = () => { for (const close of sessions) close() }
  addEventListener('pagehide', revokeAll)
  return async () => {
    stopping = true
    broker.close()
    revokeAll()
    await Promise.all([...hosts.values()].map(host => host.service.close()))
  }
}

function showRoot(root: string) {
  get('saved-root').textContent = root
  get('saved').hidden = get('clear').hidden = false
}

async function main() {
  if (location.pathname === '/approve/' || location.pathname === '/approve') return approve()
  await navigator.locks.request(config, { ifAvailable: true }, async lock => {
    if (!lock) throw Error('The Local manager is already open in another tab.')
    const existing = saved()
    const input = get('seed') as HTMLInputElement
    let shutdown: (() => Promise<void>) | undefined
    const manage = get('manage')
    const change = async (action: () => Promise<void>) => {
      if (manage.inert) return
      manage.inert = true
      report('')
      try { await action() }
      catch (error) { report(error) }
      finally { manage.inert = false }
    }
    for (const item of document.querySelectorAll('nav button')) (item as HTMLButtonElement).disabled = true
    if (existing) {
      showRoot(existing.root)
      get('state').textContent = 'Stopped'
      get('setup').textContent = 'Enter your existing root access code to restart this host. All your chains are saved.'
      get('start').textContent = 'Start host'
      input.placeholder = 'Enter your root access code'
      if (!existing.stopped) await change(async () => { shutdown = await runHost(existing) })
    }
    get('create').onsubmit = event => {
      event.preventDefault()
      void change(async () => {
        const seed = input.value
        input.value = ''
        if (!seed.trim()) throw Error('Enter a root access code.')
        const operator = privateKeyToAccount(await simpleWalletKey(seed)).address
        if (existing && operator !== existing.operator) throw Error('This access code does not match the saved root.')
        shutdown = existing ? await runHost(existing) : await runHost({ root: crypto.randomUUID(), operator }, seed)
      })
    }
    const stop = (clear: boolean) => change(async () => {
      const host = saved()
      if (!host) return
      if (clear && !confirm('Permanently delete all browser roots, development chains and user chains?')) return
      get('state').textContent = clear ? 'Clearing…' : 'Stopping…'
      localStorage.setItem(config, JSON.stringify({ ...host, stopped: true }))
      await shutdown?.()
      shutdown = undefined
      if (clear) {
        for (const item of [host, ...(host.chains ?? [])]) await erase(item)
        localStorage.removeItem(config)
      }
      location.reload()
    })
    get('stop').onclick = () => stop(false)
    get('clear').onclick = () => stop(true)
    get('manage').hidden = false
    await new Promise(() => {})
  })
}
main().catch(report)
