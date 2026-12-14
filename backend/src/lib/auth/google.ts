import { OAuth2Client } from "google-auth-library";

export type GoogleIdentity = { sub: string; email: string; name?: string; picture?: string };

let client: OAuth2Client | null = null;

/**
 * Verifies a Google Identity Services ID token (signature, issuer, expiry and audience =
 * GOOGLE_CLIENT_ID) and returns the identity, or null when the token is invalid or the email
 * is not verified. Throws only when GOOGLE_CLIENT_ID is unset (callers check that first).
 */
export async function verifyGoogleIdToken(idToken: string): Promise<GoogleIdentity | null> {
  const audience = process.env.GOOGLE_CLIENT_ID;
  if (!audience) throw new Error("GOOGLE_CLIENT_ID is not set");
  client ??= new OAuth2Client();
  try {
    const ticket = await client.verifyIdToken({ idToken, audience });
    const p = ticket.getPayload();
    if (!p?.sub || !p.email || p.email_verified !== true) return null;
    return { sub: p.sub, email: p.email.toLowerCase(), name: p.name, picture: p.picture };
  } catch {
    return null;
  }
}

/** Test hook: the shared client, so tests can stub its certificate fetch. */
export function googleClient(): OAuth2Client {
  client ??= new OAuth2Client();
  return client;
}
