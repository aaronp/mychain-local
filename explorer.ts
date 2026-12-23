import { views, byId, project } from './vendor/explorer.js'

// This sandbox receives block records, never a signer or a service port.
const route = { chain: '', theme: 'light', view: 'table', layout: 'split', contracts: [] as string[], block: undefined as number | undefined }
let history: ReturnType<typeof project>[] = []
let latest = 0
const render = views((block: number | null) => {
  route.block = block ?? undefined
  draw()
})
function draw() {
  render(route, history, latest)
  byId('older').disabled = !route.block || route.block <= (history[0]?.number ?? 1)
  for (const button of document.querySelectorAll<HTMLButtonElement>('[data-mode]'))
    button.setAttribute('aria-pressed', String(button.dataset.mode === document.body.dataset.view))
}
for (const button of document.querySelectorAll<HTMLButtonElement>('[data-mode]'))
  button.onclick = () => { route.view = button.dataset.mode!; draw() }
byId('choices').onchange = () => {
  route.contracts = [...document.querySelectorAll<HTMLInputElement>('#choices input:checked')].map(input => input.value)
  draw()
}
byId('clearFilters').onclick = () => { route.contracts = []; draw() }
const cursor = byId('cursor') as HTMLInputElement
cursor.oninput = () => { route.block = cursor.valueAsNumber; draw() }
byId('close').onclick = () => { route.block = undefined; draw() }
byId('older').onclick = () => { if (route.block) route.block--; draw() }
byId('newer').onclick = () => { if (route.block) route.block++; draw() }

const { port1, port2 } = new MessageChannel()
port1.onmessage = ({ data }) => {
  route.chain = data.id
  latest = data.height
  history = data.records.map(project)
  cursor.min = String(history[0]?.number ?? 1)
  if (route.block && route.block < Number(cursor.min)) route.block = undefined
  draw()
}
parent.postMessage('local-explorer-ready', location.origin, [port2])
