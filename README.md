# FeFa

FeFa is a browser-based medical record system for individual doctors in Brazil. Its goal is to make it clear and practical to find a patient, record a clinical encounter, and review that patient's history on desktop and mobile screens.

Each doctor has a separate account and a separate set of patient records. The product is online only. The first release focuses on doctor-entered text records and a Brazilian Portuguese interface. Patient information is sensitive personal data; privacy, access control, and recoverability are product requirements from the start.

## Project documents

- [Product brief](docs/product.md): users, goals, scope, experience requirements, release criteria, and open product questions.
- [Foundation decision](docs/decisions/0001-foundation.md): agreed application, database, and authentication direction.
- [First SvelteKit implementation](docs/decisions/0002-first-sveltekit-implementation.md): the concrete choices made while building it (dates, tokens, change history, tests).
- [Prescription and medication history](docs/decisions/0003-prescription.md): how medications are recorded per encounter, the shared catalog and isolation between doctors.
- [Migration from the legacy app](docs/migration.md): what the new app covers compared with the Next.js app, and what is still open.
- [Ideas for later](docs/ideas.md): product ideas recorded for the future, not planned work.

Read the product brief before defining a feature. Record new product decisions there or in a focused decision document before implementing them.

## Repository status

The `migracao-sveltekit` branch holds the new SvelteKit, PostgreSQL and Drizzle app: Google sign-in, patients (list, search, create, edit, soft delete) and encounters (add, list newest or oldest first, edit with change history, soft delete), for laptop and phone screens. Legacy data is not imported yet; see [docs/migration.md](docs/migration.md).

The code on `main` is still the earlier Next.js, React, Prisma, and MySQL implementation. The `astro`, `svelte` and `js-old-school` branches are historical explorations, not the implementation base.

## Running it locally

You need Node.js 22 or newer and PostgreSQL 16 (or Docker).

```sh
npm install
cp .env.example .env            # local defaults; read the comments in the file
npm run db:local start          # starts a PostgreSQL in .pgdata (needs local PostgreSQL binaries)
#   or: docker compose up -d     # the same databases in a container
npm run db:migrate              # creates the tables
npm run doctor:add -- medica@exemplo.com "Dra. Exemplo"   # invite a doctor (fictional data only)
npm run dev                     # http://localhost:5173
```

With `DEV_LOGIN=true` (the default in `.env.example`) the login page shows "Entrar sem Google", which signs in any invited, active doctor by email. It works only in `npm run dev` and in test builds, and never in production. To sign in with Google, set `GOOGLE_CLIENT_ID` to a Web OAuth client ID from Google Cloud whose authorized JavaScript origins include your address.

Doctor accounts are managed by the operator: `npm run doctor:add`, `npm run doctor:deactivate` (also ends refresh tokens; records are kept) and `npm run doctor:activate`.

## Tests

| Command | What it checks | Needs |
| --- | --- | --- |
| `npm run check` | Svelte and TypeScript types | — |
| `npm run test:unit` | Formatting, dates, CPF and phone rules | — |
| `npm run test:integration` | Record rules against a real PostgreSQL: doctor isolation (also enforced by the database), soft delete, change history, edit conflicts, duplicate warnings, prescription history, refresh-token rotation | `TEST_DATABASE_URL` |
| `npm run test:e2e:http` | The production build over HTTP and plain forms: sign-in, access control, the whole patient and encounter flow | `TEST_DATABASE_URL` |
| `npm run test:e2e` | The above plus the interface in Chromium at laptop and phone sizes | `TEST_DATABASE_URL`, `npx playwright install chromium` |

The integration and end-to-end tests wipe the database in `TEST_DATABASE_URL`, and refuse to run unless its name contains `test`. GitHub Actions runs all of them on every pull request ([.github/workflows/ci.yml](.github/workflows/ci.yml)).

## Deploying

Vercel with a Neon PostgreSQL database in São Paulo, with a preview address and database branch for each pull request. Setup and the owner's steps are in [docs/deploy.md](docs/deploy.md). Any other Node host also works: `npm run build`, `npm run db:migrate`, then `npm start` with the variables from `.env.example` and `ORIGIN` set to the public address.
