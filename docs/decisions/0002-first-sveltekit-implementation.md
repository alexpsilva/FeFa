# 0002: First SvelteKit implementation

Status: Proposed with the `migracao-sveltekit` pull request, 2026-12-18. Builds on [0001](0001-foundation.md).

## Context

Alex asked for the first stage of the migration: list patients, open and edit a patient's details (name, age, phones and the fields the legacy app already had), add encounters with their text, browse a patient's encounter history and edit encounters, all usable in laptop and phone browsers. These are the choices made while building it. Each can be revisited.

## Decisions

- **Stack.** SvelteKit 3 with Svelte 5, Vite, Tailwind CSS 4, Drizzle with postgres.js, zod for form validation, `@sveltejs/adapter-vercel` on Vercel and `@sveltejs/adapter-node` everywhere else (see [deploy.md](../deploy.md)). Pages render on the server and every form works without JavaScript; JavaScript adds in-place saving, the unsaved-text guard and the phone list editor.
- **Dates.** Encounter dates and birth dates are calendar days (`date` columns), not instants, so a late-evening encounter cannot move to the next day. "Today" (form defaults, no future dates) is computed in `America/Sao_Paulo`. Timestamps (`created_at`, `updated_at`, audit times) are stored with time zone and shown in São Paulo time. Age is derived from the birth date, never stored.
- **Patient fields.** Only the name is required. Birth date, CPF (checked digit, stored as 11 digits), phones (a list, 8 to 15 digits each, stored as text), address and a general note are optional. The legacy app required a birth date; the new one does not, as the product brief says.
- **Encounters.** One date and one free-text note. The patient page shows encounters newest first by default, because the latest visit is what a doctor usually needs, with a switch to oldest first for reading the history in chronological order. Text is shown in full, with line breaks kept.
- **Change history.** Every create, update and soft delete of a patient or encounter writes an `audit_events` row with who and when. Updates also keep the previous version (`before`), so earlier versions of an encounter are visible on its edit page. Saving without changes writes nothing.
- **Edit conflicts.** Edit forms carry the record's `updated_at`. If the record changed after the page was opened (another tab or device), the save is refused, the typed text stays in the form and the doctor sees why.
- **Duplicates.** On creation, a patient with the same name (ignoring case and accents) or the same CPF in the doctor's own list produces a warning with links to the matches. The doctor can create the patient anyway.
- **Search.** By name, ignoring case and accents, with a trigram index for scale; a query that is mostly digits also matches CPF prefixes and phone digits. Twenty results per page.
- **Soft delete.** Patients and encounters are hidden, never removed. A deleted patient's encounters are hidden with them. There is no restore screen; restoring is an operator task (set `deleted_at` back to null and add a `restore` audit event).
- **Authentication.** Google Identity Services returns an ID token that the server verifies (audience = `GOOGLE_CLIENT_ID`, verified email). Only invited, active doctors get in. The access token is an HS256 JWT in an `HttpOnly`, `SameSite=Lax` cookie (`Secure` on HTTPS), lifetime 15 minutes, carrying only the doctor's id. The refresh token is random, stored only as a SHA-256 hash, lives 30 days and rotates on every use. A rotated token used again within 30 seconds is accepted without rotating (parallel requests from one browser); after that it revokes its whole sign-in family. Signing out revokes the family; deactivating a doctor revokes all their refresh tokens.
- **Development sign-in.** (Removed on 2026-12-19, see [0004](0004-users-admin.md).) An email-only sign-in for invited doctors existed for local work and automated tests. It is on only with `DEV_LOGIN=true`, only under the dev server unless `ALLOW_DEV_LOGIN_IN_BUILD=true`, and never when `FEFA_ENV` or `VERCEL_ENV` is `production`.
- **Security headers.** Every response sends `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff` and `Referrer-Policy: same-origin` (it was `no-referrer` until 2026-12-19; browsers then sent `Origin: null` on plain form posts, which SvelteKit refused as cross-site, so forms without JavaScript enhancement, like sign-out and delete, failed in browsers); signed-in pages send `Cache-Control: no-store`. SvelteKit refuses cross-site form posts.
- **Tests.** Unit tests (vitest) for pure rules; integration tests against a real PostgreSQL that is wiped and migrated on each run; end-to-end tests (Playwright) against the production build, over plain HTTP and in Chromium at laptop and phone sizes, including a check that no page scrolls sideways. All of them run in GitHub Actions with a PostgreSQL service.

## Open

- The production Google OAuth client, production secrets and backups: see [deploy.md](../deploy.md).
- Patient change history is recorded but not yet shown on screen; only encounter history is.
