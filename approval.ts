// Use the sign-in gesture to open Local. Only the destination and a fresh
// nonce cross origins. The access code stays in the app's own form.
export function approve(uri: string, LOCAL: string): Promise<MessagePort> {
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
