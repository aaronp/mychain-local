import { portFetch } from './vendor/transport.js'
import { destination } from './policy'

declare const LOCAL: string
const uri = new URL(location.href).searchParams.get('chainURL')
const app = document.querySelector<HTMLScriptElement>('script[data-app]')!.dataset.app!
const nativeFetch = window.fetch.bind(window)
let active: { origin: string; chain: string; via: ReturnType<typeof portFetch> } | undefined
const isBrowser = (url: URL) => url.hostname.endsWith('.browser.invalid')

// Never fall back to HTTP for a virtual host, even if a grant is missing.
window.fetch = ((input, init) => {
  const url = new URL(input instanceof Request ? input.url : String(input), location.href)
  if (!isBrowser(url)) return nativeFetch(input, init)
  if (url.origin !== active?.origin) return Promise.reject(Error('Connect to the browser host first.'))
  return active.via(input, init)
}) as typeof fetch
addEventListener('pagehide', () => active?.via.close())

const load = () => {
  document.body.inert = true
  const script = document.createElement('script')
  script.type = 'module'
  script.src = app
  script.onload = () => { document.body.inert = false }
  document.head.append(script)
}

function start(uri: string, resume: () => void) {
  const { origin, chain } = destination(uri)
  const dialog = document.createElement('dialog')
  const connect = document.createElement('button')
  connect.textContent = 'Connect to browser host'
  const status = document.createElement('p')
  dialog.append(connect, status)
  document.body.append(dialog)
  const cancel = document.createElement('button')
  cancel.textContent = 'Cancel'
  cancel.onclick = () => dialog.close()
  dialog.append(cancel)
  dialog.onclose = () => {
    dialog.remove()
    if (resume === load) location.replace(location.pathname)
  }
  dialog.showModal()
  connect.onclick = () => {
    const popup = window.open(LOCAL + '/approve/?app=' + encodeURIComponent(location.origin), '_blank', 'popup,width=540,height=620')
    if (!popup) { status.textContent = 'Allow popups to connect.'; return }
    const nonce = crypto.randomUUID()
    connect.disabled = cancel.disabled = true
    dialog.oncancel = event => event.preventDefault()
    status.textContent = 'Approve the connection in Local.'
    function receive(event: MessageEvent) {
      if (event.origin !== LOCAL || event.source !== popup) return
      if (event.data === 'mychain-local-ready') {
        popup!.postMessage({ type: 'mychain-local-request', nonce, uri }, LOCAL)
      } else if (event.data?.type === 'mychain-local-result' && event.data.nonce === nonce) {
        stop()
        if (!event.ports.length) { status.textContent = event.data.message; return }
        active?.via.close()
        active = { origin, chain, via: portFetch(event.ports[0]!) }
        dialog.remove()
        resume()
      }
    }
    function stop() {
      removeEventListener('message', receive)
      clearInterval(timer)
      popup!.close()
      connect.disabled = cancel.disabled = false
      dialog.oncancel = null
      status.textContent = 'Connection cancelled.'
    }
    const deadline = Date.now() + 90000
    const timer = setInterval(() => { if (popup.closed || Date.now() >= deadline) stop() }, 500)
    addEventListener('message', receive)
  }
}
// Identity unwraps invitation links in its input handler. A sign-in can
// select a new chain even when the page was opened without a query string.
const field = document.querySelector<HTMLInputElement>('#chain')
if (field?.form) {
  const form = field.form
  form.addEventListener('submit', event => {
    const url = URL.parse(field.value)
    if (!url || !isBrowser(url)) return
    try {
      const { origin, chain } = destination(url.href)
      if (chain === 'root') throw Error('Use your personal chain URL from Admin, not the root URL.')
      if (active?.origin === origin && active.chain === chain) return
      event.preventDefault()
      event.stopImmediatePropagation()
      const value = field.value
      start(url.href, () => {
        if (field.value === value) form.requestSubmit()
      })
    } catch (error) {
      event.preventDefault()
      event.stopImmediatePropagation()
      form.querySelector('[role=alert]')!.textContent = (error as Error).message
    }
  }, true)
}

if (uri && URL.parse(uri)?.hostname.endsWith('.browser.invalid')) {
  try {
    start(uri, load)
  } catch {
    load()
  }
} else load()
