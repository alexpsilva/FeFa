# Repository guidance

- Read [docs/product.md](docs/product.md) when defining or changing product behavior. Read [docs/decisions/0001-foundation.md](docs/decisions/0001-foundation.md) and [0002](docs/decisions/0002-first-sveltekit-implementation.md) when making architecture, data, or authentication choices.
- The `migracao-sveltekit` branch holds the SvelteKit/PostgreSQL/Drizzle app; `main` still holds the legacy Next.js/Prisma/MySQL app until that branch is merged. Keep this distinction clear in code changes and documentation. [docs/migration.md](docs/migration.md) tracks parity and legacy data import.
- Keep each doctor's patient and encounter records isolated. Check ownership on every record operation; signing in alone does not authorize access to a record. Record queries live in `src/lib/server/records.ts` and take the doctor's id.
- Do not put real patient information in fixtures, logs, analytics, screenshots, examples, or issue text.
- Record a new product or architecture decision in `docs/` when implementation changes an agreed boundary. Keep this file short and point to the relevant document instead of duplicating it.
- SvelteKit 3 conventions used here: config in `vite.config.ts`; app modules imported as `#lib/...` with the file extension; environment variables declared in `src/env.ts` and read from `$app/env/private`.
- Before opening a pull request, run `npm run check`, `npm run test:unit`, `npm run test:integration` and `npm run test:e2e:http` (see README for the test database).
