import { defineEnvVars } from '@sveltejs/kit/env';

const optional = (value: string | undefined) => value ?? '';

const positiveInt = (name: string, fallback: number) => (value: string | undefined) => {
	if (value === undefined || value === '') return fallback;
	const n = Number(value);
	if (!Number.isInteger(n) || n <= 0) throw new Error(`${name} must be a positive integer`);
	return n;
};

/** Environment variables, validated when the app starts. See .env.example. */
export const variables = defineEnvVars({
	DATABASE_URL: {
		description: 'PostgreSQL connection string.',
		schema: (value) => {
			if (!value) throw new Error('DATABASE_URL is required');
			return value;
		}
	},
	ACCESS_TOKEN_SECRET: {
		description: 'Secret that signs access tokens. At least 32 characters.',
		schema: (value) => {
			if (!value || value.length < 32) throw new Error('ACCESS_TOKEN_SECRET must have at least 32 characters');
			return value;
		}
	},
	ACCESS_TOKEN_TTL_SECONDS: {
		description: 'Access token lifetime in seconds (default 900).',
		schema: positiveInt('ACCESS_TOKEN_TTL_SECONDS', 15 * 60)
	},
	REFRESH_TOKEN_TTL_DAYS: {
		description: 'Refresh token lifetime in days (default 30).',
		schema: positiveInt('REFRESH_TOKEN_TTL_DAYS', 30)
	},
	GOOGLE_CLIENT_ID: {
		description: 'Google OAuth web client ID. Empty hides the Google button.',
		schema: optional
	},
	DEV_LOGIN: {
		description: 'Set to "true" to allow sign-in by email without Google (development and tests only).',
		schema: optional
	},
	ALLOW_DEV_LOGIN_IN_BUILD: {
		description: 'Set to "true" to allow DEV_LOGIN in a built app, for automated tests. Never in production.',
		schema: optional
	},
	FEFA_ENV: {
		description: 'Set to "production" on the production deployment; it always disables DEV_LOGIN.',
		schema: optional
	},
	VERCEL_ENV: {
		description: 'Set by Vercel: production, preview or development.',
		schema: optional
	}
});
