import { expect, test } from 'bun:test'
import { destination, permits, permitsCredentials, permitsLabs } from './policy'

const root = crypto.randomUUID()
const chain = crypto.randomUUID()
const origin = 'https://' + root + '.browser.invalid'

test('only a browser host and a single explicit target select a grant', () => {
  expect(destination(origin + '/c/root')).toEqual({ root, chain: 'root', origin })
  expect(destination(origin + '/chains/' + chain + '/')).toEqual({ root, chain, origin })
  expect(destination(origin + '/c/laura:credentials').chain).toBe('laura:credentials')
  expect(destination(origin + '/c/laura-chain').chain).toBe('laura-chain')
  for (const uri of [origin + '/c/' + root, origin + '/chains/alias', origin + '/c/root?chainURL=x',
    origin + '/c/root#code=x', origin + '.example/c/root', origin.replace('https:', 'http:') + '/c/root'])
    expect(() => destination(uri)).toThrow()
})

test('personal grants exclude sibling chains and root management', () => {
  const allowed = (path: string, method = 'GET') => permits(new Request(origin + path, { method }), root, chain)
  const child = '/chains/' + chain
  expect(allowed(child + '/submit', 'POST')).toBe(true)
  expect(allowed('/chains/' + root + '/submit', 'POST')).toBe(true)
  expect(allowed('/chains/root/welcome/' + chain)).toBe(true)
  expect(allowed('/chains/' + root + '/identity?chain=' + chain + '&deployments=1')).toBe(true)
  expect(allowed('/chains/' + root + '/identity?chain=' + crypto.randomUUID() + '&deployments=1')).toBe(false)
  expect(allowed('/chains/' + crypto.randomUUID() + '/adopt', 'POST')).toBe(false)
  for (const path of ['/chains', '/chains/' + root + '/inventory', '/chains/root/welcome/' + crypto.randomUUID(),
    child + 'x/nonce', child + '/../root/nonce', '/chains/' + root + '/identity?chain=' + chain + '&chain=other'])
    expect(allowed(path)).toBe(false)
  expect(allowed('/chains/' + root + '/deploy', 'POST')).toBe(false)
})

test('Labs can use only the selected chain, without host administration', () => {
  const allowed = (path: string, method = 'GET') => permitsLabs(new Request(origin + path, { method }), chain)
  expect(allowed('/chains/' + chain + '/rpc', 'POST')).toBe(true)
  expect(allowed('/chains/' + chain + '/blocks')).toBe(true)
  expect(allowed('/chains/' + root + '/submit', 'POST')).toBe(false)
  expect(allowed('/chains/' + chain + '/deployment', 'POST')).toBe(false)
  expect(allowed('/chains/' + chain, 'DELETE')).toBe(false)
})

test('Credentials grants only cover the selected chain and its public ledger routes', () => {
  const allowed = (path: string, method = 'GET') => permitsCredentials(new Request(origin + path, { method }), chain)
  const api = '/c/' + chain + '/api/credentials/'
  expect(allowed(api + 'configuration')).toBe(true)
  expect(allowed(api + 'documents/0x' + 'a'.repeat(64))).toBe(true)
  expect(allowed(api + 'configuration', 'POST')).toBe(false)
  expect(allowed('/c/' + root + '/api/credentials/configuration')).toBe(false)
  expect(allowed('/chains/' + root + '/submit', 'POST')).toBe(false)
  expect(allowed('/chains/' + chain + '/submit', 'POST')).toBe(true)
})
