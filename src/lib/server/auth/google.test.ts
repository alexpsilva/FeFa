// The real Google check, with Google's library replaced by a fake that exists only in this test.
import { beforeEach, describe, expect, it, vi } from 'vitest';

const verifyIdToken = vi.fn();
vi.mock('google-auth-library', () => ({
	OAuth2Client: class {
		verifyIdToken = verifyIdToken;
	}
}));

const { verifyGoogleCredential } = await import('./google');

const ticket = (payload: Record<string, unknown> | undefined) => ({ getPayload: () => payload });

describe('verifyGoogleCredential', () => {
	beforeEach(() => verifyIdToken.mockReset());

	it('returns the verified email in lowercase, checking the token was made for our client', async () => {
		verifyIdToken.mockResolvedValue(ticket({ email: 'Medica.Teste@Exemplo.com', email_verified: true }));
		expect(await verifyGoogleCredential('token', 'our-client-id')).toBe('medica.teste@exemplo.com');
		expect(verifyIdToken).toHaveBeenCalledWith({ idToken: 'token', audience: 'our-client-id' });
	});

	it('refuses an email Google did not verify, a token without email and a token Google rejects', async () => {
		verifyIdToken.mockResolvedValueOnce(ticket({ email: 'x@exemplo.com', email_verified: false }));
		expect(await verifyGoogleCredential('token', 'our-client-id')).toBeNull();
		verifyIdToken.mockResolvedValueOnce(ticket({ email_verified: true }));
		expect(await verifyGoogleCredential('token', 'our-client-id')).toBeNull();
		verifyIdToken.mockRejectedValueOnce(new Error('Wrong recipient, payload audience != requiredAudience'));
		expect(await verifyGoogleCredential('token', 'our-client-id')).toBeNull();
	});

	it('refuses everything when no Google client is configured', async () => {
		expect(await verifyGoogleCredential('token', '')).toBeNull();
		expect(verifyIdToken).not.toHaveBeenCalled();
	});
});
