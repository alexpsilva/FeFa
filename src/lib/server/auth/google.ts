import { OAuth2Client } from 'google-auth-library';

let client: OAuth2Client | undefined;

/** Verifies a Google Identity Services ID token and returns its verified email, or null. */
export async function verifyGoogleCredential(credential: string, clientId: string): Promise<string | null> {
	if (!clientId) return null;
	client ??= new OAuth2Client();
	try {
		const ticket = await client.verifyIdToken({ idToken: credential, audience: clientId });
		const payload = ticket.getPayload();
		if (!payload?.email || !payload.email_verified) return null;
		return payload.email.toLowerCase();
	} catch {
		return null;
	}
}
