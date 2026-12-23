import { CHAIN_ID_RE } from './vendor/transport.js'
type HostedChain = { chainId: string; head: unknown; reservation?: { welcome: boolean; alias: string } }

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

export function chainLinks(root: string, identity: string, ids: string[]) {
  const base = 'https://' + root + '.browser.invalid'
  const list = document.getElementById('chains')!
  const key = 'mychain-browser-links:' + root
  const labels: Record<string, string> = JSON.parse(localStorage.getItem(key) ?? '{}')
  function render(chains: Record<string, string>) {
    list.replaceChildren()
    for (const [id, alias] of Object.entries(chains)) {
      if (!CHAIN_ID_RE.test(id) || id === root) continue
      const permanent = base + '/chains/' + id
      const url = new URL(identity)
      url.searchParams.set('chainURL', permanent)
      const row = document.createElement('article')
      const title = document.createElement('strong')
      title.textContent = alias || id
      const open = document.createElement('a')
      open.href = url.href
      open.target = '_blank'
      open.rel = 'noopener'
      open.textContent = 'Open Identity ↗'
      row.append(title, open, copy('Copy Identity link', url.href), copy('Copy chain URL', permanent))
      list.append(row)
    }
    if (!list.childElementCount) list.textContent = 'Add a user in Admin to create a personal chain.'
  }
  // Existing browser hosts may predate the alias cache. UUIDs still work.
  render(Object.fromEntries(ids.map(id => [id, labels[id] ?? ''])))
  return {
    // Reuse the result of Admin's authorised inventory read. Keep only
    // display labels and stable IDs, never signing keys or invitation codes.
    update(rows: HostedChain[]) {
      const chains = Object.fromEntries(rows.filter(row => row.head && row.reservation?.welcome)
        .map(row => [row.chainId, row.reservation!.alias]))
      render(chains)
      localStorage.setItem(key, JSON.stringify(chains))
    },
    clear() { localStorage.removeItem(key) },
  }
}

export function rootCopy(rootURL: string) {
  document.getElementById('admin')!.after(copy('Copy root URL', rootURL))
}
