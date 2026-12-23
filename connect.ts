import { portFetch } from './vendor/transport.js'
import { destination } from './policy'

declare const LOCAL: string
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

// Use the sign-in gesture to open Local. Only the destination and a fresh
// nonce cross origins. The access code stays in the app's own form.
function approve(uri: string): Promise<MessagePort> {
  return new Promise((resolve, reject) => {
    const popup = window.open(LOCAL + '/approve/?app=' + encodeURIComponent(location.origin), '_blank', 'popup,width=540,height=620')
    if (!popup) throw Error('Allow popups for this site, then sign in again.')
    const nonce = crypto.randomUUID()
    function receive(event: MessageEvent) {
      if (event.origin !== LOCAL || event.source !== popup) return
      if (event.data === 'mychain-local-ready') {
        popup!.postMessage({ type: 'mychain-local-request', nonce, uri }, LOCAL)
      } else if (event.data?.type === 'mychain-local-result' && event.data.nonce === nonce) {
        stop()
        if (event.ports[0]) resolve(event.ports[0])
        else reject(Error(event.data.message || 'Connection denied.'))
      }
    }
    function stop() {
      removeEventListener('message', receive)
      removeEventListener('pagehide', cancel)
      clearInterval(timer)
      popup!.close()
    }
    function cancel() {
      stop()
      reject(Error('Connection cancelled. Sign in again to retry.'))
    }
    const deadline = Date.now() + 90000
    const timer = setInterval(() => { if (popup.closed || Date.now() >= deadline) cancel() }, 500)
    addEventListener('message', receive)
    addEventListener('pagehide', cancel)
  })
}

// Admin normalizes its host to an origin. Identity unwraps invitations into
// the chain field. Read the current selection, including pasted destinations.
const admin = document.querySelector<HTMLInputElement>('#host')
const field = admin ?? document.querySelector<HTMLInputElement>('#chain')
if (field?.form) {
  const form = field.form
  const status = document.createElement('p')
  status.setAttribute('role', 'status')
  status.hidden = true
  form.append(status)
  form.addEventListener('submit', async event => {
    if (form.inert) {
      event.preventDefault()
      event.stopImmediatePropagation()
      return
    }
    const value = field.value
    const url = URL.parse(value)
    if (!url || !isBrowser(url)) return
    const error = form.querySelector('[role=alert]')!
    try {
      if (admin && ['/', '/chains', '/chains/', '/chains/root', '/chains/root/'].includes(url.pathname))
        url.pathname = '/c/root'
      const { origin, chain } = destination(url.href)
      if (admin && chain !== 'root') throw Error('Use a root chain URL for Admin.')
      if (!admin && !field.hasAttribute('data-labs') && chain === 'root') throw Error('Use your personal chain URL from Admin, not the root URL.')
      if (active?.origin === origin && active.chain === chain) return
      event.preventDefault()
      event.stopImmediatePropagation()
      // Direct magic links submit on load. Let the user click Sign in so
      // the browser can open the popup without a separate connect dialog.
      if (navigator.userActivation && !navigator.userActivation.isActive) return
      error.textContent = ''
      status.textContent = 'Approve the connection in Local.'
      status.hidden = false
      form.inert = true
      const port = await approve(url.href)
      if (field.value !== value) { port.close(); return }
      active?.via.close()
      active = { origin, chain, via: portFetch(port) }
    } catch (reason) {
      event.preventDefault()
      event.stopImmediatePropagation()
      error.textContent = (reason as Error).message
      return
    } finally {
      form.inert = false
      status.hidden = true
    }
    form.requestSubmit()
  }, true)
}
load()
