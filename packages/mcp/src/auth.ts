import { createRemoteJWKSet, jwtVerify, type JWTVerifyGetKey } from 'jose'
import type { Db } from './db'

export class AuthError extends Error {
  constructor(
    message: string,
    /** 401 = no/invalid token (client should re-authenticate), 403 = valid token, not allowed. */
    readonly status: 401 | 403
  ) {
    super(message)
  }
}

export interface Principal {
  userId: string
  clientId: string
  email: string | undefined
}

export interface VerifierOptions {
  /** https://<ref>.supabase.co */
  supabaseUrl: string
  /** Restrict to these OAuth client ids (the Claude connector you registered). Empty = any client. */
  allowedClientIds?: string[]
  /** Test hook: supply keys instead of fetching the project's JWKS. */
  keys?: JWTVerifyGetKey
}

/**
 * Verifies a Supabase OAuth access token: asymmetric signature against the project's JWKS,
 * issuer, audience, expiry — and that it was issued to an OAuth client (`client_id`), so an
 * ordinary staff session token lifted from the admin app can't be replayed here.
 */
export function createTokenVerifier(opts: VerifierOptions) {
  const issuer = `${opts.supabaseUrl.replace(/\/$/, '')}/auth/v1`
  const keys = opts.keys ?? createRemoteJWKSet(new URL(`${issuer}/.well-known/jwks.json`))
  const allowed = opts.allowedClientIds?.filter(Boolean) ?? []

  return async (token: string): Promise<Principal> => {
    let payload
    try {
      ;({ payload } = await jwtVerify(token, keys, {
        issuer,
        audience: 'authenticated',
        algorithms: ['RS256', 'ES256'], // never HS256: the shared secret must not be involved
      }))
    } catch {
      throw new AuthError('Invalid or expired access token.', 401)
    }
    const userId = payload.sub
    const clientId = payload['client_id']
    if (!userId) throw new AuthError('Token has no subject.', 401)
    if (typeof clientId !== 'string' || !clientId) {
      throw new AuthError('Token was not issued through the OAuth flow.', 401)
    }
    if (allowed.length > 0 && !allowed.includes(clientId)) {
      throw new AuthError('This OAuth client is not allowed.', 403)
    }
    const email = payload['email']
    return { userId, clientId, email: typeof email === 'string' ? email : undefined }
  }
}

/**
 * Second gate, after the token: the user must be an active, non-deleted staff member whose profile
 * is on the allow-list. Runs through the caller's own token, so it is itself subject to RLS.
 * (RLS stays the real data boundary; this keeps e.g. a member account from even connecting.)
 */
export async function assertAllowedStaff(db: Db, userId: string, allowedProfiles: string[]): Promise<void> {
  const { data, error } = await db()
    .from('staff')
    .select('is_active, deleted, profile:profiles!profile_id(name)')
    .eq('auth_user_id', userId)
    .maybeSingle()
  if (error) throw new AuthError('Could not verify staff access.', 403)
  const profile = Array.isArray(data?.profile) ? data?.profile[0] : data?.profile
  if (!data || data.deleted || !data.is_active || !profile || !allowedProfiles.includes(profile.name)) {
    throw new AuthError('This account is not allowed to use the NovaFit connector.', 403)
  }
}
