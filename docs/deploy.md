# Deploying on Vercel with Neon

Status: chosen 2026-12-18 (Alex). Not live yet; the account steps below are the owner's.

## How it works

- **App:** Vercel builds the repository with `@sveltejs/adapter-vercel` (selected automatically when the `VERCEL` variable is set) and runs it as Node 22 functions in São Paulo (`gru1`). Locally and in CI the app still builds for plain Node.
- **Database:** Neon PostgreSQL, created from the Vercel Marketplace in the AWS São Paulo region (`sa-east-1`). The integration adds `DATABASE_URL` (pooled) and `DATABASE_URL_UNPOOLED` (direct) to the Vercel project. The app uses the pooled address; migrations use the direct one.
- **Migrations:** Vercel runs `npm run vercel-build`, which applies pending migrations and then builds. A failed migration stops the deploy.
- **Framework:** `vercel.json` names SvelteKit and the build command, so the Vercel project's own preset (it was Next.js when the old app was imported) doesn't matter.
- **Build without secrets:** SvelteKit runs the app's env schema while it builds. `DATABASE_URL` and `ACCESS_TOKEN_SECRET` are not checked there; `src/lib/server/config.ts` checks them on first use, so a build never needs production secrets and a missing secret shows as a clear error at runtime.
- **Health check:** `GET /healthz` answers `{"ok":true,"migrations":N}` when the app runs and reaches its database, and 503 otherwise. It shows no record data and needs no sign-in.
- **Previews:** every push to a pull request gets its own preview address. With Neon's "Create database branch for deployment: Preview" option, each Git branch gets its own database branch (`preview/<branch>`), so a pull request's migrations never touch production.

## Owner's setup steps

1. Create a Vercel account with the GitHub login and import `alexpsilva/FeFa`, giving Vercel's GitHub app access to that repository only. Framework preset: SvelteKit. Vercel's free Hobby plan is for personal, non-commercial use; use Pro before real doctors use FeFa.
2. In the Vercel project, add Neon from Storage (Marketplace): region São Paulo, connect it to the project for Production and Preview, and turn on database branches for Preview deployments.
3. In Settings → Environment Variables, add `ACCESS_TOKEN_SECRET` (48 or more random characters, marked Sensitive) with one value for Production and a different one for Preview, and `FEFA_ENV=production` for Production only.
4. Google sign-in: create an OAuth client (Web application) in Google Cloud, with the production address under Authorized JavaScript origins, and set `GOOGLE_CLIENT_ID` in Vercel. Google does not accept wildcard origins, so a preview gets Google sign-in only on a stable branch address added there.
5. Invite the first doctor: run `npm run doctor:add` with `DATABASE_URL` pointing at the production database (from the Neon console), or ask Claude for the SQL to run in Neon's SQL editor.

## Before real patient data

- Preview database branches start as a copy of Neon's default branch. Once production holds real patients, previews must branch from a schema-only or empty branch instead, so real records never reach a preview.
- Turn on Vercel Deployment Protection for previews, check Neon's backup and restore window, and rehearse a restore (see [0001](decisions/0001-foundation.md)).
- The development sign-in stays off on Vercel: it needs `ALLOW_DEV_LOGIN_IN_BUILD=true`, which must never be set there, and `FEFA_ENV=production` blocks it in production regardless.
