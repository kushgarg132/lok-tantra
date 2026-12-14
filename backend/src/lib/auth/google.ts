import { OAuth2Client } from "google-auth-library";

export type GoogleIdentity = { sub: string; email: string; name?: string; picture?: string };

/** Google's signing certificates could not be fetched: a transport problem, not a bad token. */
export class GoogleUnavailableError extends Error {}

let client: OAuth2Client | null = null;

/** The shared client (it caches Google's certificates); tests stub its certificate fetch. */
export function googleClient(): OAuth2Client {
  client ??= new OAuth2Client();
  return client;
}

/**
 * Verifies a Google Identity Services ID token (signature, issuer, expiry and audience =
 * GOOGLE_CLIENT_ID) and returns the identity, or null when the token is invalid or the email
 * is not verified. Throws GoogleUnavailableError when Google's certificates cannot be fetched,
 * and a plain Error when GOOGLE_CLIENT_ID is unset (callers check that first).
 */
export async function verifyGoogleIdToken(idToken: string): Promise<GoogleIdentity | null> {
  const audience = process.env.GOOGLE_CLIENT_ID;
  if (!audience) throw new Error("GOOGLE_CLIENT_ID is not set");
  const c = googleClient();
  try {
    await c.getFederatedSignonCertsAsync(); // cached; fails only on a transport problem
  } catch (err) {
    throw new GoogleUnavailableError(String(err));
  }
  try {
    const ticket = await c.verifyIdToken({ idToken, audience });
    const p = ticket.getPayload();
    if (!p?.sub || !p.email || p.email_verified !== true) return null;
    return { sub: p.sub, email: p.email.toLowerCase(), name: p.name, picture: p.picture };
  } catch {
    return null;
  }
}
