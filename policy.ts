import { CHAIN_ID_RE, validChainAlias } from './vendor/transport.js'

export function destination(value: string) {
  const url = new URL(value)
  const root = url.hostname.split('.')[0]!
  const chain = url.pathname.match(/^\/(?:c|chains)\/([^/]+)\/?$/)?.[1]
  const alias = chain && url.pathname.startsWith('/c/') && validChainAlias(chain)
  if (!CHAIN_ID_RE.test(root) || url.origin !== 'https://' + root + '.browser.invalid' ||
      url.search || url.hash || url.username || url.password ||
      !chain || chain === root || (chain !== 'root' && !CHAIN_ID_RE.test(chain) && !alias)) throw Error('Invalid browser chain')
  return { root, chain, origin: url.origin }
}

// The service still verifies signatures and applies the hosted chain policy.
export function permits(req: Request, root: string, chain: string) {
  if (!['GET', 'POST', 'DELETE', 'PUT'].includes(req.method)) return false
  if (chain === 'root') return true
  const { pathname, search } = new URL(req.url)
  if (pathname === '/chains/' + chain || pathname.startsWith('/chains/' + chain + '/')) return true
  const directory = '/chains/' + root
  if (req.method === 'POST') return pathname === directory + '/call' || pathname === directory + '/submit'
  if (req.method !== 'GET') return false
  return /^\/u\/[a-z0-9-]{1,32}(?:\/(?:profile\.json|id|id\/did\.json|avatar\/pic\.jpg))?$/.test(pathname) ||
    pathname === directory + '/nonce' || pathname === '/health' || pathname === '/chains/' + root + '/deployment' ||
    pathname === '/chains/root/welcome/' + chain ||
    (pathname === '/chains/' + root + '/identity' && (search === '?chain=' + chain || search === '?chain=' + chain + '&deployments=1'))
}

// A Labs grant never includes a sibling chain or host administration.
export function permitsLabs(request: Request, id: string) {
  const { pathname } = new URL(request.url)
  if (request.method === 'GET' && pathname === '/health') return true
  const prefix = '/chains/' + id
  if (pathname === prefix) return request.method === 'GET'
  if (!pathname.startsWith(prefix + '/')) return false
  const route = pathname.slice(prefix.length)
  return request.method === 'GET' ? ['/blocks', '/state', '/nonce', '/abi'].includes(route)
    : request.method === 'POST' && ['/rpc', '/call', '/submit', '/abi'].includes(route)
}

export function permitsCredentials(request: Request, id: string) {
  if (permitsLabs(request, id)) return true
  const { pathname, search } = new URL(request.url)
  const prefix = '/c/' + id + '/api/credentials/'
  return request.method === 'GET' && !search && pathname.startsWith(prefix) &&
    /^(configuration|documents\/0x[a-f0-9]{64})$/.test(pathname.slice(prefix.length))
}
