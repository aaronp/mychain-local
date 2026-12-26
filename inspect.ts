import { NodeClient, simpleWalletKey, inceptionKey, privateKeyToAccount } from './vendor/host.js'

const get = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T
export type Row = { scope: string; parent?: string; id: string; alias: string; kind: string }
export type Handle = (request: Request) => Promise<Response>

export type Source = {
  handle: Handle
  service: { subscribe(request: Request): Promise<Response | {
    subscribe(next: (head: { number: number }) => void, error: (error: Error) => void): () => void
  }> }
}

export function inspector(root: string, sourceFor: (scope: string) => Source) {
  const viewer = get('viewer')
  const picker = get<HTMLSelectElement>('selected')
  // Isolate the SVG clip path from the matching chain in the hidden table.
  const icon = document.createElement('visual-polygon')
  icon.setAttribute('size', '28')
  icon.style.display = 'flex'
  get('selected-icon').attachShadow({ mode: 'open' }).append(icon)
  const source = get<HTMLSelectElement>('source')
  const form = get<HTMLFormElement>('unlock')
  const code = get<HTMLInputElement>('reader')
  const error = get('read-error')
  const refresh = get<HTMLButtonElement>('reload')
  let items: Row[] = []
  let version = 0
  let unsubscribe: (() => void) | undefined
  let port: MessagePort | undefined
  let frame: HTMLIFrameElement | undefined
  let snapshot: { id: string; height: number; records: unknown[] } | undefined

  function lock() {
    version++
    unsubscribe?.()
    unsubscribe = undefined
    port?.close()
    port = frame = snapshot = undefined
    viewer.replaceChildren()
    refresh.onclick = null
    refresh.hidden = get('lock').hidden = true
    form.hidden = form.inert = false
    error.textContent = code.value = get('height').textContent = ''
  }
  get('lock').onclick = lock
  window.addEventListener('pagehide', lock)
  window.addEventListener('message', event => {
    if (!frame || event.source !== frame.contentWindow || event.data !== 'local-explorer-ready' || !event.ports[0]) return
    port?.close()
    port = event.ports[0]
    port.postMessage(snapshot)
  })
  function choose(id: string) {
    lock()
    picker.value = id
    icon.setAttribute('value', id)
    const selected = items.find(item => item.id === id)!
    get('detail-id').textContent = id
    get('provisioning-role').textContent = selected.kind
    const identities = items.filter(item => item.scope === selected.scope && item.kind === 'Welcome')
    const owner = selected.alias.split(':')[0]
    source.replaceChildren(new Option('Seed wallet', ''), ...identities.map(item => new Option(item.alias || item.id, item.id)))
    if (selected.kind === 'Welcome') source.value = id
    if (selected.kind === 'Personal') source.value = identities.find(item => item.alias === owner + '-chain')?.id ?? identities[0]?.id ?? ''
    get('source-label').hidden = selected.scope === id
    get('access-hint').textContent = selected.scope === id ? 'Enter your root access code to read this chain.' :
      'Use the access code for an authorized wallet. For a personal chain, choose the welcome chain you used to create it.'
  }
  picker.onchange = () => {
    choose(picker.value)
    history.replaceState(null, '', '#' + picker.value)
  }
  form.onsubmit = async event => {
    event.preventDefault()
    const id = picker.value
    const { scope } = items.find(item => item.id === id)!
    const { handle, service } = sourceFor(scope)
    const current = ++version
    const value = code.value
    code.value = error.textContent = ''
    form.inert = true
    try {
      const key = await (source.value ? inceptionKey(scope, source.value, value) : simpleWalletKey(value))
      if (current !== version) return
      const client = new NodeClient('https://' + scope + '.browser.invalid', privateKeyToAccount(key), {
        fetch: (input: RequestInfo | URL, options?: RequestInit) => handle(new Request(input, options)),
      })
      async function read(height: number) {
        refresh.disabled = true
        const start = Math.max(0, height - 100)
        let after = Math.max(start, snapshot?.height ?? 0)
        const records = snapshot?.records.slice(start - (snapshot.height - snapshot.records.length)) ?? []
        while (after < height) {
          if (version !== current) return
          const { blocks } = await client.blocks(id, after)
          if (!blocks.length) throw Error('Incomplete block history')
          for (const record of blocks) {
            if (record.header.number !== ++after) throw Error('Unexpected block number')
            records.push(record)
            if (after === height) break
          }
        }
        if (current !== version) return
        snapshot = { id, height, records }
        get('height').textContent = 'Live · Block #' + height
        if (port) port.postMessage(snapshot)
        else if (!frame) {
          frame = document.createElement('iframe')
          frame.title = 'Chain Explorer'
          frame.sandbox.add('allow-scripts')
          frame.src = '/explorer.html'
          viewer.replaceChildren(frame)
        }
        form.hidden = true
        refresh.disabled = refresh.hidden = get('lock').hidden = false
      }
      const showError = (reason: unknown) => {
        if (version !== current) return
        lock()
        error.textContent = (reason as { status?: number }).status === 403 ?
          'This key cannot read the selected chain. Check the wallet and access code.' : String(reason)
      }
      // Subscribe before reading. The first notification includes the current
      // head, and subsequent notifications arrive only after a saved block.
      const url = new URL(await client.subscribeUrl(id))
      url.protocol = 'https:'
      if (current !== version) return
      const heads = await service.subscribe(new Request(url))
      if (current !== version) return
      if (heads instanceof Response) return showError(Object.assign(Error('Cannot follow this chain.'), { status: heads.status }))
      let reading = false
      let latest = -1
      async function follow(height: number) {
        latest = Math.max(latest, height)
        if (reading || current !== version) return
        reading = true
        try {
          while (current === version && latest > (snapshot?.height ?? -1)) await read(latest)
        } catch (error) { showError(error) }
        finally { reading = false }
      }
      unsubscribe = heads.subscribe(head => void follow(head.number), showError)
      refresh.onclick = async () => {
        refresh.disabled = true
        try { await follow((await client.info(id)).head.number) }
        catch (error) { showError(error) }
        finally { if (current === version) refresh.disabled = false }
      }
    } catch (e) {
      if (current === version) { form.inert = false; error.textContent = String(e) }
    }
  }
  return {
    lock, choose,
    has: (id: string) => items.some(item => item.id === id),
    selected: () => picker.value,
    update(rows: Row[]) {
      const previous = picker.value
      items = rows
      picker.replaceChildren(...rows.map(item => new Option([item.parent, item.alias || item.id].filter(Boolean).join(' / '), item.id)))
      if (rows.some(item => item.id === previous)) picker.value = previous
      else {
        choose(root)
        if (location.hash && !get('explorer-page').hidden) history.replaceState(null, '', '#' + root)
      }
    },
  }
}
