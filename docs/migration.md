# Migration from the legacy Next.js app

Status: 2026-12-18, first stage on the `migracao-sveltekit` branch.

## What the new app covers

| Legacy (Next.js, `main`) | New (SvelteKit) |
| --- | --- |
| Google sign-in, any Google account with a `User` row | Google sign-in for invited, active doctors; operator scripts to invite and deactivate; short access token and rotating refresh token |
| Patient list with search and pagination | Same, searching name without accents, CPF and phone; shows age, phone and last encounter date |
| Create, edit, delete a patient (name, birthday, CPF, phones, address, note) | Same fields, only the name required; duplicate warning; soft delete; edit conflict check |
| Appointments (date and description) per patient | Encounters (date and text) per patient: add, list newest or oldest first, edit with change history, soft delete |
| Insurance model (`Insurance`) | Not migrated: insurance is outside the first release in [product.md](product.md) |
| Desktop-oriented layout | Layout for phone and laptop browsers |

## Still to do before real use

1. **Hosting and database.** Pending decision. The app builds for Node today; moving to another host may mean another SvelteKit adapter.
2. **Google OAuth client** for each deployed address, and production secrets (`ACCESS_TOKEN_SECRET`, `DATABASE_URL`).
3. **Legacy data import.** Not built. A one-off script would read the MySQL database (`User`, `Pacient`, `Phone`, `Appointment`) and write doctors, patients and encounters, keeping the original created and updated times. Open points: whether there is real data to import at all, how to map legacy appointment timestamps to calendar days (São Paulo time), and what to do with legacy patients' required birthdays that were placeholders.
4. **Backups and a tested restore**, audit review and the LGPD deployment review from [0001](decisions/0001-foundation.md).
5. **Operator restore** of soft-deleted records is a manual database task today; it needs a written procedure.
