# Repository guidance

- Read [docs/product.md](docs/product.md) when defining or changing product behavior. Read [docs/decisions/0001-foundation.md](docs/decisions/0001-foundation.md) and [0002](docs/decisions/0002-first-sveltekit-implementation.md) when making architecture, data, or authentication choices.
- The `migracao-sveltekit` branch holds the SvelteKit/PostgreSQL/Drizzle app; `main` still holds the legacy Next.js/Prisma/MySQL app until that branch is merged. Keep this distinction clear in code changes and documentation. [docs/migration.md](docs/migration.md) tracks parity and legacy data import.
- Every permission check happens on the server, in `src/hooks.server.ts` and server loads/actions; treat the browser as untrusted (Alex, 2026-12-19). Hiding a button is never access control. The account's profile and active flag come from the database, never from the token.
- Accounts are "usuários" with a profile (`users.role`: `admin` or `doctor`); say "usuário", not "médico", for accounts. Admins own no records and read a doctor's records only in the read-only "Ver como" mode ([docs/decisions/0004-users-admin.md](docs/decisions/0004-users-admin.md)).
- Google is the only sign-in, in every environment. Do not add another sign-in path, not even for development or tests; tests create sessions themselves (`tests/e2e/session.ts`).
- Keep each doctor's patient, encounter, prescription and medication records isolated. Check ownership on every record operation; signing in alone does not authorize access to a record. Record queries live in `src/lib/server/records.ts` and `src/lib/server/prescriptions.ts` and take the doctor's id.
- Do not put real patient information in fixtures, logs, analytics, screenshots, examples, or issue text.
- Record a new product or architecture decision in `docs/` when implementation changes an agreed boundary. Keep this file short and point to the relevant document instead of duplicating it.
- SvelteKit 3 conventions used here: config in `vite.config.ts`; app modules imported as `#lib/...` with the file extension; environment variables declared in `src/env.ts` and read from `$app/env/private`.
- Before opening a pull request, run `npm run check`, `npm run test:unit`, `npm run test:integration` and `npm run test:e2e:http` (see README for the test database).
- Pull requests: while FeFa has no real users, Alex asked (2026-12-18) that an agent merge its own pull request once it is complete and CI passes, so he can test in production. This stops at go-live: from then on every pull request waits for Alex's review and merge.
