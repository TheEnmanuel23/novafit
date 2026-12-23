import { test } from 'node:test'
import assert from 'node:assert/strict'
import { SignJWT, generateKeyPair, exportJWK, createLocalJWKSet } from 'jose'
import { createTokenVerifier, AuthError } from '../src/auth'
import { handleMcpRequest, protectedResourceMetadata, type McpHttpConfig } from '../src/http'
import type { Db } from '../src/db'

const SUPABASE_URL = 'https://abc.supabase.co'
const ISSUER = `${SUPABASE_URL}/auth/v1`

const { publicKey, privateKey } = await generateKeyPair('ES256')
const jwk = { ...(await exportJWK(publicKey)), alg: 'ES256', use: 'sig', kid: 'k1' }
const keys = createLocalJWKSet({ keys: [jwk] })
const other = await generateKeyPair('ES256')

async function sign(claims: Record<string, unknown> = {}, o: { key?: CryptoKey; iss?: string; aud?: string; exp?: string } = {}) {
  return new SignJWT({ role: 'authenticated', client_id: 'claude-client', ...claims })
    .setProtectedHeader({ alg: 'ES256', kid: 'k1' })
    .setSubject('user-1')
    .setIssuer(o.iss ?? ISSUER)
    .setAudience(o.aud ?? 'authenticated')
    .setIssuedAt()
    .setExpirationTime(o.exp ?? '10m')
    .sign(o.key ?? privateKey)
}

const verify = createTokenVerifier({ supabaseUrl: SUPABASE_URL, keys, allowedClientIds: ['claude-client'] })

test('verifier accepts a valid OAuth token', async () => {
  const p = await verify(await sign({ email: 'a@b.c' }))
  assert.equal(p.userId, 'user-1')
  assert.equal(p.clientId, 'claude-client')
})

for (const [name, mk] of [
  ['wrong signing key', () => sign({}, { key: other.privateKey })],
  ['wrong issuer', () => sign({}, { iss: 'https://evil.example/auth/v1' })],
  ['wrong audience', () => sign({}, { aud: 'something-else' })],
  ['expired', () => sign({}, { exp: '-1m' })],
] as const) {
  test(`verifier rejects ${name} with 401`, async () => {
    await assert.rejects(verify(await mk()), (e: unknown) => e instanceof AuthError && e.status === 401)
  })
}

test('verifier rejects a session token with no client_id (not issued via OAuth)', async () => {
  const t = await new SignJWT({ role: 'authenticated' })
    .setProtectedHeader({ alg: 'ES256', kid: 'k1' }).setSubject('user-1').setIssuer(ISSUER)
    .setAudience('authenticated').setExpirationTime('10m').sign(privateKey)
  await assert.rejects(verify(t), (e: unknown) => e instanceof AuthError && e.status === 401)
})

test('verifier rejects an OAuth client that is not on the allow-list with 403', async () => {
  await assert.rejects(verify(await sign({ client_id: 'someone-else' })), (e: unknown) => e instanceof AuthError && e.status === 403)
})

test('verifier rejects HS256 tokens', async () => {
  const t = await new SignJWT({ client_id: 'claude-client' })
    .setProtectedHeader({ alg: 'HS256' }).setSubject('user-1').setIssuer(ISSUER).setAudience('authenticated')
    .setExpirationTime('10m').sign(new TextEncoder().encode('shared-secret-shared-secret-shared'))
  await assert.rejects(verify(t), AuthError)
})

// ── HTTP handler ───────────────────────────────────────────────────────────
const staffDb = (row: unknown): Db => () =>
  ({ from: () => ({ select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: row, error: null }) }) }) }) }) as never

const adminRow = { is_active: true, deleted: false, profile: { name: 'Global Admin' } }
const cfg = (row: unknown): McpHttpConfig => ({
  supabaseUrl: SUPABASE_URL, publishableKey: 'pk', publicBaseUrl: 'https://mcp.example.com',
  allowedProfiles: ['Global Admin'], allowedClientIds: ['claude-client'], verify, dbFor: () => staffDb(row),
} as McpHttpConfig & { dbFor: () => Db } as never)

const rpc = (headers: Record<string, string> = {}, body: unknown = { jsonrpc: '2.0', id: 1, method: 'tools/list' }) =>
  new Request('https://mcp.example.com/mcp', {
    method: 'POST',
    headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream', ...headers },
    body: JSON.stringify(body),
  })

test('no token → 401 with a resource_metadata challenge', async () => {
  const res = await handleMcpRequest(rpc(), cfg(adminRow))
  assert.equal(res.status, 401)
  assert.match(res.headers.get('www-authenticate') ?? '', /resource_metadata="https:\/\/mcp\.example\.com\/\.well-known\/oauth-protected-resource"/)
})

test('garbage token → 401 invalid_token', async () => {
  const res = await handleMcpRequest(rpc({ authorization: 'Bearer nope' }), cfg(adminRow))
  assert.equal(res.status, 401)
  assert.match(res.headers.get('www-authenticate') ?? '', /invalid_token/)
})

test('valid token but not a staff member → 403', async () => {
  const res = await handleMcpRequest(rpc({ authorization: `Bearer ${await sign()}` }), cfg(null))
  assert.equal(res.status, 403)
})

for (const [name, row] of [
  ['inactive staff', { ...adminRow, is_active: false }],
  ['deleted staff', { ...adminRow, deleted: true }],
  ['receptionist profile', { ...adminRow, profile: { name: 'Recepcionista' } }],
] as const) {
  test(`valid token, ${name} → 403`, async () => {
    const res = await handleMcpRequest(rpc({ authorization: `Bearer ${await sign()}` }), cfg(row))
    assert.equal(res.status, 403)
  })
}

test('GET is not allowed (stateless server)', async () => {
  const res = await handleMcpRequest(new Request('https://mcp.example.com/mcp', { method: 'GET' }), cfg(adminRow))
  assert.equal(res.status, 405)
})

test('valid admin token → tools/list works and exposes only read tools', async () => {
  const res = await handleMcpRequest(rpc({ authorization: `Bearer ${await sign()}` }), cfg(adminRow))
  assert.equal(res.status, 200)
  const body = (await res.json()) as { result: { tools: { name: string; annotations?: { readOnlyHint?: boolean } }[] } }
  const names = body.result.tools.map((t) => t.name)
  assert.ok(names.includes('list_members') && names.includes('get_inventory'))
  assert.ok(body.result.tools.every((t) => t.annotations?.readOnlyHint === true), 'every tool must be read-only')
})

test('protected resource metadata points at Supabase as the authorization server', () => {
  const m = protectedResourceMetadata({ publicBaseUrl: 'https://mcp.example.com', supabaseUrl: SUPABASE_URL })
  assert.equal(m.resource, 'https://mcp.example.com/mcp')
  assert.deepEqual(m.authorization_servers, [ISSUER])
})
