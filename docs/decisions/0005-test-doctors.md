# 0005: Ephemeral test doctors and "Entrar como"

Status: Agreed with Alex on 2026-12-19 and 2026-12-20, implemented on the `medicos-teste` branch. Extends [0004](0004-users-admin.md).

## Context

Alex has one Google account and wants it to be the admin. An admin owns no patients, and "Ver como" on a real doctor is read-only, so the admin could not go through the doctor flows to test FeFa or reproduce a reported problem. A Gmail alias does not help: Google's ID token carries the account's own email.

## Decisions

- **Test doctors.** On the Usuários screen an admin creates a test doctor with a name only (`users.test_expires_at` set, no email). It never signs in: it has no email, and the session lookup and refresh tokens refuse it. A test doctor is always a doctor and stays a test doctor; a real account never becomes one (database checks).
- **"Entrar como".** On a test doctor, the admin's "Ver como" becomes "Entrar como", with full doctor permissions: the same server-side cookie and split screen, but `hooks.server.ts` lets writes through because the target is a test doctor. Real doctors stay read-only. Every page opened and every write in either mode is recorded in `admin_access_events` (new `method` column), and the user's page marks writes. The doctor's own records functions record the test doctor as the author of what is created there.
- **Seven days, then gone for good.** A test doctor expires 7 days after it is created (`TEST_DOCTOR_DAYS`). From that moment FeFa treats it as gone: it leaves the list, its page answers 404, and an admin still "inside" it gets a 410 page on the next request. An admin can also delete it early ("Excluir agora").
- **Hard delete, only for test doctors.** Deleting a test doctor removes it and everything it owns from the database (prescription items, encounters, patients, its own medications, audit events, access records, refresh tokens): Alex's decision, the one exception to "no hard delete". Database triggers on those tables refuse to delete any row that does not belong to a test doctor, so no bug or query can delete real data. Soft deletes are updates and are not affected.
- **Daily cleanup.** Vercel Cron (`vercel.json`, every day at 06:00 UTC, 03:00 in Brasília; once a day is what the Hobby plan allows) calls `GET /api/limpeza-testes` with `Authorization: Bearer <CRON_SECRET>`. Without `CRON_SECRET` (16 characters or more) the endpoint answers 503 and deletes nothing. It answers only a count.
- **Tests.** Integration: creation (no email, 7 days), no session for test doctors, immediate expiry, "Excluir agora" and the cleanup deleting everything of the test doctor and nothing else, the database guard refusing every delete of real data (catalog included), the account checks. HTTP: every doctor flow in "Entrar como", the access record with writes, deletion and the 410 afterwards, expiry, a forged session for a test doctor getting nothing, the cleanup endpoint's secret. Browser: creating a test doctor, adding a patient in "Entrar como", deleting it.
