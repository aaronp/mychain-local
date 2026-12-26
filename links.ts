import 'visual-icons/elements'
import { copyDialog } from './copy'
import { inspector, type Source, type Row } from './inspect'
import { CHAIN_ID_RE } from './vendor/transport.js'
type HostedChain = { chainId: string; head: unknown; reservation?: { entity: string; welcome: boolean; alias: string } }

function copy(label: string, value: string) {
  const button = document.createElement('button')
  button.className = 'copy'
  button.textContent = label
  let timer: ReturnType<typeof setTimeout>
  button.onclick = async () => {
    try {
      await navigator.clipboard.writeText(value)
      button.textContent = 'Copied'
      clearTimeout(timer)
      timer = setTimeout(() => { button.textContent = label }, 1800)
    } catch { window.prompt(label, value) }
  }
  return button
}

export function clearLinks(root: string) {
  localStorage.removeItem('mychain-browser-links:' + root)
}

type Target = Source & { name?: string; ids: string[] }
type Label = { alias: string; welcome: boolean; identityId?: string }
type Labels = Record<string, Label>
export function chainLinks(root: string, admin: string, identity: string, labs: string, hosts: ReadonlyMap<string, Target>, wasm: Uint8Array) {
  const showCopy = copyDialog(wasm)
  const list = document.getElementById('chains')!
  const inventory = new Map<string, Labels>()
  for (const [scope, { ids }] of hosts) {
    // Older managers only saved aliases for welcome chains.
    const saved: Record<string, Label | string> = JSON.parse(localStorage.getItem('mychain-browser-links:' + scope) ?? '{}')
    inventory.set(scope, Object.fromEntries(ids.map(id => {
      const label = saved[id]
      return [id, typeof label === 'object' ? label : { alias: label ?? '', welcome: true }]
    })))
  }
  const explorer = inspector(root, scope => hosts.get(scope)!)
  const get = (id: string) => document.getElementById(id)!
  const search = get('search') as HTMLInputElement
  const nav = document.querySelectorAll<HTMLButtonElement>('nav button')
  function page(id: string) {
    if (id !== 'explorer') explorer.lock()
    for (const item of nav) {
      const active = item.dataset.page === id
      get(item.dataset.page + '-page').hidden = !active
      if (active) {
        item.setAttribute('aria-current', 'page')
        document.querySelector('h1')!.textContent = item.querySelector('span')!.textContent
      } else item.removeAttribute('aria-current')
    }
    get('tools').hidden = id !== 'chains'
    history.replaceState(null, '', location.pathname + location.search + (id === 'explorer' ? '#' + explorer.selected() : ''))
    if (id === 'chains') render()
  }
  for (const item of nav) {
    item.disabled = false
    item.onclick = () => page(item.dataset.page!)
  }
  function open(app: string, title: string, uri: string) {
    const url = new URL(app)
    url.searchParams.set('chainURL', uri)
    const link = document.createElement('a')
    link.href = url.href
    link.target = '_blank'
    link.rel = 'noopener'
    link.className = 'action'
    link.textContent = title + ' ↗'
    return link
  }
  function render() {
    const rows: Row[] = []
    for (const [scope, host] of hosts) {
      rows.push({ scope, id: scope, alias: host.name ?? 'Root', kind: host.name ? 'Development' : 'Root' })
      for (const [id, { alias, welcome }] of Object.entries(inventory.get(scope)!)) {
        if (CHAIN_ID_RE.test(id) && id !== scope)
          rows.push({ scope, id, parent: host.name ?? 'Root', alias, kind: welcome ? 'Welcome' : 'Personal' })
      }
    }
    explorer.update(rows)
    const needle = search.value.trim().toLowerCase()
    list.replaceChildren()
    for (const { scope, id, alias, kind, parent } of rows) {
      const base = 'https://' + scope + '.browser.invalid'
      if (![alias, id, parent].join(' ').toLowerCase().includes(needle)) continue
      const row = document.createElement('tr')
      row.classList.toggle('selected', id === explorer.selected())
      const name = document.createElement('button')
      name.className = 'name'
      name.textContent = alias || 'Unnamed chain'
      const code = document.createElement('code')
      code.textContent = parent ? parent + ' / ' + id : id
      if (id === root) code.id = 'root'
      const icon = document.createElement('visual-polygon')
      icon.setAttribute('size', '36')
      icon.setAttribute('aria-hidden', 'true')
      icon.setAttribute('value', id)
      const label = document.createElement('div')
      label.className = 'chain-label'
      label.append(icon, name, code)
      row.insertCell().append(label)
      const actions = document.createElement('div')
      actions.className = 'chain-actions'
      actions.popover = 'auto'
      const more = document.createElement('button')
      more.className = 'more'
      more.setAttribute('aria-label', 'Actions for ' + (alias || id))
      more.textContent = '•••'
      more.popoverTargetElement = actions
      actions.addEventListener('beforetoggle', event => {
        if ((event as ToggleEvent).newState !== 'open') return
        const box = more.getBoundingClientRect()
        actions.style.right = Math.max(8, innerWidth - box.right) + 'px'
        const above = innerHeight - box.bottom < 260 && box.top > innerHeight - box.bottom
        actions.style.top = above ? 'auto' : box.bottom + 4 + 'px'
        actions.style.bottom = above ? innerHeight - box.top + 4 + 'px' : 'auto'
      })
      const permanent = base + '/chains/' + id
      if (id === scope) {
        const uri = base + '/c/root'
        const link = open(admin, 'Open Admin', uri)
        if (id === root) link.id = 'admin'
        actions.append(link, copy(id === root ? 'Copy root URL' : 'Copy URL', uri))
      } else {
        if (kind === 'Welcome') {
          const link = open(identity, 'Open Identity', permanent)
          actions.append(link, copy('Copy Identity link', link.href))
        }
        actions.append(copy('Copy chain URL', permanent))
      }
      const lab = open(labs, 'Open Labs', id === scope ? base + '/c/root' : permanent)
      const identityId = inventory.get(scope)?.[id]?.identityId
      if (kind === 'Welcome' || kind === 'Personal') {
        const subject = kind === 'Welcome' ? id : identityId
        if (subject && CHAIN_ID_RE.test(subject)) lab.href += '&identityId=' + subject
      }
      const duplicate = document.createElement('button')
      duplicate.textContent = 'Copy chain…'
      duplicate.onclick = () => {
        actions.hidePopover()
        showCopy(hosts.get(scope)!.service, { scope, id, alias, kind }, inventory.get(scope)!)
      }
      actions.append(lab, duplicate)
      row.insertCell().append(more, actions)
      row.onclick = event => {
        if (event.target === more || actions.contains(event.target as Node)) return
        explorer.choose(id)
        page('explorer')
      }
      list.append(row)
    }
    const count = list.childElementCount
    get('total').textContent = count + (count === 1 ? ' chain' : ' chains')
    get('empty').hidden = count > 0
  }
  search.oninput = render
  get('tools').hidden = false
  function save(scope: string, labels: Labels) {
    inventory.set(scope, labels)
    render()
    localStorage.setItem('mychain-browser-links:' + scope, JSON.stringify(labels))
  }
  render()
  function navigate() {
    const id = location.hash.slice(1)
    if (!explorer.has(id)) return page('chains')
    explorer.choose(id)
    page('explorer')
  }
  window.addEventListener('hashchange', navigate)
  if (location.hash) navigate()
  return {
    add(scope: string) {
      inventory.set(scope, {})
      search.value = ''
      render()
    },
    update(scope: string, rows: HostedChain[]) {
      const identities = new Map(rows.filter(row => row.reservation?.welcome)
        .map(row => [row.reservation!.entity, row.chainId]))
      save(scope, Object.fromEntries(rows.filter(row => row.head && row.reservation)
        .map(row => [row.chainId, { alias: row.reservation!.alias, welcome: row.reservation!.welcome, identityId: identities.get(row.reservation!.entity) }])))
    },
    personal(scope: string, rows: (Label & { id: string; ready: boolean })[]) {
      const labels = inventory.get(scope)!
      const identityId = rows.find(row => row.welcome)?.id
      for (const { id, alias, welcome, ready } of rows)
        if (ready) labels[id] = { alias, welcome, identityId }
      save(scope, labels)
    },
  }
}
