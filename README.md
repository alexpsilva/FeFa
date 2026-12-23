# FeFa

FeFa is a browser-based medical record system for individual doctors in Brazil. Its goal is to make it clear and practical to find a patient, record a clinical encounter, and review that patient's history on desktop and mobile screens.

Each doctor has a separate account and a separate set of patient records. The product is online only. The first release focuses on doctor-entered text records and a Brazilian Portuguese interface. Patient information is sensitive personal data; privacy, access control, and recoverability are product requirements from the start.

## Project documents

- [Product brief](docs/product.md): users, goals, scope, experience requirements, release criteria, and open product questions.
- [Foundation decision](docs/decisions/0001-foundation.md): agreed application, database, and authentication direction.
- [First SvelteKit implementation](docs/decisions/0002-first-sveltekit-implementation.md): the concrete choices made while building it (dates, tokens, change history, tests).
- [Prescription and medication history](docs/decisions/0003-prescription.md): how medications are recorded per encounter, the shared catalog and isolation between doctors.
- [Users, admins and "Ver como"](docs/decisions/0004-users-admin.md): user profiles, the Usuários screen, immediate deactivation and the read-only admin view.
- [Test doctors and "Entrar como"](docs/decisions/0005-test-doctors.md): ephemeral test doctors an admin uses with full doctor permissions, deleted for good after 7 days.
- [Practice setup and data import](docs/decisions/0012-practice-setup-and-data-import.md): a new doctor's setup period, importing an existing practice's records from Excel or CSV, and "Iniciar consultório".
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
npm run db:seed                 # fictional local accounts with a password, and fictional patients
npm run dev                     # http://localhost:5173
```

Sign in with email and password using the accounts that `npm run db:seed` prints (`admin.local@fefa.test`, `medica.local@fefa.test`, `medico.local@fefa.test`; password `fefa-local-somente-teste`, or `FEFA_SEED_PASSWORD`). The script refuses to run against a database that is not on your computer. To use Google locally, set `GOOGLE_CLIENT_ID` to a Web OAuth client ID from Google Cloud whose authorized JavaScript origins include `http://localhost:5173`, and add your own account in the local database (fictional data only for anything else):

```sql
insert into users (name, email, role) values ('Seu nome', 'seu.email@gmail.com', 'admin');   -- or 'doctor'
```

Admins manage doctor accounts on the Usuários screen (add, edit, deactivate, reactivate, with history), and generate the one-time link a user opens to set or reset a password. A new doctor starts in setup: the admin may import an existing practice's records (Excel or CSV, "Importar dados") and then presses "Iniciar consultório", after which the doctor signs in and nothing more can be imported. Admins themselves are added only in the database. See [decision 0004](docs/decisions/0004-users-admin.md), [decision 0007](docs/decisions/0007-password-login.md) and [decision 0012](docs/decisions/0012-practice-setup-and-data-import.md).

## Tests

| Command | What it checks | Needs |
| --- | --- | --- |
| `npm run check` | Svelte and TypeScript types | — |
| `npm run test:unit` | Formatting, dates, CPF and phone rules, the Google token check, reading and checking import files | — |
| `npm run test:integration` | Record rules against a real PostgreSQL: doctor isolation (also enforced by the database), soft delete, change history, edit conflicts, duplicate warnings, prescription history, refresh-token rotation, password links, password sign-in and its blocks, user accounts and deactivation, test doctors and the database guard against deleting real data, practice setup and data import | `TEST_DATABASE_URL` |
| `npm run test:e2e:http` | The production build over HTTP and plain forms: access control for doctors and admins, "Ver como" refusing writes, "Entrar como" on test doctors, password links and password sign-in, the daily cleanup, deactivation, the data import and "Iniciar consultório", the whole patient and encounter flow | `TEST_DATABASE_URL` |
| `npm run test:e2e` | The above plus the interface in Chromium at laptop and phone sizes | `TEST_DATABASE_URL`, `npx playwright install chromium` (or `E2E_CHROMIUM_PATH` pointing to any recent Chromium) |

The integration and end-to-end tests wipe the database in `TEST_DATABASE_URL`, and refuse to run unless its name contains `test`. GitHub Actions runs all of them on every pull request ([.github/workflows/ci.yml](.github/workflows/ci.yml)).

## Deploying

Vercel with a Neon PostgreSQL database in São Paulo, with a preview address and database branch for each pull request. Setup and the owner's steps are in [docs/deploy.md](docs/deploy.md). Any other Node host also works: `npm run build`, `npm run db:migrate`, then `npm start` with the variables from `.env.example` and `ORIGIN` set to the public address.
