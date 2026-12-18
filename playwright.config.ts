import { defineConfig, devices } from '@playwright/test';
import { loadEnv } from 'vite';

const env = { ...loadEnv('test', process.cwd(), ''), ...process.env };
const PORT = Number(env.E2E_PORT ?? 4173);
const baseURL = `http://localhost:${PORT}`;
const databaseUrl = env.TEST_DATABASE_URL ?? 'postgres://fefa@localhost:5432/fefa_test';

export default defineConfig({
	testDir: 'tests/e2e',
	globalSetup: './tests/e2e/global-setup.ts',
	forbidOnly: !!process.env.CI,
	retries: process.env.CI ? 1 : 0,
	reporter: process.env.CI ? [['list'], ['html', { open: 'never' }]] : 'list',
	use: { baseURL, trace: 'retain-on-failure', locale: 'pt-BR', timezoneId: 'America/Sao_Paulo' },
	projects: [
		// Talks to the server over HTTP only, without a browser: runs anywhere
		{
			name: 'http',
			testMatch: /http\.spec\.ts/,
			use: { extraHTTPHeaders: { origin: baseURL, accept: 'text/html' } }
		},
		// The real interface in a browser, on a laptop screen and on a phone screen
		{ name: 'desktop', testMatch: /ui\.spec\.ts/, use: { ...devices['Desktop Chrome'] } },
		{ name: 'mobile', testMatch: /ui\.spec\.ts/, use: { ...devices['Pixel 7'] } }
	],
	webServer: {
		// The production build, as it runs when deployed, against the test database
		command: 'npm run build && node build',
		url: `${baseURL}/login`,
		reuseExistingServer: !process.env.CI,
		timeout: 180_000,
		env: {
			PORT: String(PORT),
			ORIGIN: baseURL,
			DATABASE_URL: databaseUrl,
			ACCESS_TOKEN_SECRET: 'e2e-only-secret-e2e-only-secret-e2e-only',
			GOOGLE_CLIENT_ID: '',
			DEV_LOGIN: 'true',
			ALLOW_DEV_LOGIN_IN_BUILD: 'true'
		}
	}
});
