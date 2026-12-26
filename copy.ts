import { prepareChainCopy, inceptionKey, simpleWalletKey, privateKeyToAccount } from './vendor/host.js'
import type { Row, Source } from './inspect'

export function copyDialog(wasm: Uint8Array) {
  const get = <T extends HTMLElement = HTMLElement>(name: string) => document.getElementById('copy-' + name) as T
  const dialog = get<HTMLDialogElement>('chain')
  const form = get<HTMLFormElement>('form')
  const source = get<HTMLSelectElement>('source')
  const code = get<HTMLInputElement>('code')
  const payer = get<HTMLInputElement>('payer')
  const url = get<HTMLInputElement>('url')
  const submit = get<HTMLButtonElement>('submit')
  const close = get<HTMLButtonElement>('close')
  const status = get('status')
  const result = get<HTMLButtonElement>('result')
  result.onclick = async () => {
    const uri = get('target').textContent!
    try { await navigator.clipboard.writeText(uri); result.textContent = 'Copied' }
    catch { window.prompt('Copy destination URL', uri) }
  }
  close.onclick = () => dialog.close()
  dialog.oncancel = event => { if (form.inert) event.preventDefault() }
  dialog.onclose = () => {
    form.onsubmit = null
    form.reset()
    status.textContent = ''
  }
  return (service: Source['service'], row: Row, labels: Record<string, { welcome: boolean; alias: string; identityId?: string }>) => {
    get('name').textContent = row.alias || row.kind
    get('id').textContent = row.id
    source.replaceChildren(new Option('Development seed', ''))
    for (const [id, label] of Object.entries(labels)) {
      if (label.welcome) source.add(new Option(label.alias || id, id))
    }
    source.value = row.kind === 'Welcome' ? row.id : labels[row.id]?.identityId || ''
    get('source-label').hidden = row.scope === row.id
    get('inputs').hidden = submit.hidden = false
    result.hidden = get('review').hidden = true
    result.textContent = 'Copy destination URL'
    close.textContent = 'Cancel'
    submit.textContent = 'Review copy'
    let plan: Awaited<ReturnType<typeof prepareChainCopy>> | undefined
    form.onsubmit = async event => {
      event.preventDefault()
      if (form.inert || submit.hidden) return
      form.inert = true
      status.classList.remove('problem')
      try {
        if (!plan) {
          status.textContent = 'Checking access and replaying the source…'
          const secret = code.value
          const paymentCode = payer.value
          const destination = {
            welcome: url.value,
            signer: async (root: string, welcome: string) => privateKeyToAccount(await inceptionKey(root, welcome, paymentCode)),
          }
          code.value = payer.value = ''
          const key = source.value ? await inceptionKey(row.scope, source.value, secret) : await simpleWalletKey(secret)
          plan = await prepareChainCopy(service, row.id, privateKeyToAccount(key), destination, wasm)
          get('inputs').hidden = true
          code.required = payer.required = false
          get('review').hidden = false
          get('summary').textContent = 'Block ' + plan.height + ' · @' + plan.handle + ' · ' + plan.balance + (plan.balance === 1 ? ' deploy token available' : ' deploy tokens available')
          get('target').textContent = plan.uri
          status.textContent = plan.reserved ? 'Resume the existing reservation without spending another token.' : 'The destination charges 1 deploy token when it reserves the chain.'
          submit.textContent = plan.reserved ? 'Resume copy' : 'Copy for 1 deploy token'
          return
        }
        status.textContent = 'Copying and verifying the destination…'
        await plan.copy()
        status.textContent = 'Copy verified at block ' + plan.height + '.'
        result.hidden = false
        submit.hidden = true
        close.textContent = 'Done'
        plan = undefined
      } catch (error) {
        status.classList.add('problem')
        const message = error instanceof Error ? error.message : 'Copy failed.'
        status.textContent = (message === 'Failed to fetch' ? 'Cannot reach the destination. Check its URL and whether it allows ' + location.origin + '.' : message) +
          (plan ? ' Check the destination before retrying. A token may already be reserved.' : '')
        if (plan) submit.textContent = 'Retry same copy'
      } finally { form.inert = false }
    }
    code.required = payer.required = true
    dialog.showModal()
  }
}
