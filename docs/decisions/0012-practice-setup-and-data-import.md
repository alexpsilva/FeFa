# 0012: Practice setup and importing an existing practice's records

Date: 2026-12-23. Approved by Alex the same day (design first, then implementation).

## Context

FeFa should be ready to bring in the records of a practice that already exists. Alex asked for one common import, available only to admins at first, used when a new doctor (or practice) is set up. There is no export from the practice's current system to look at yet, so FeFa defines its own file.

## Decision

- **Setup period.** Every new doctor starts in setup (`users.started_at` is null), real or test. While in setup the doctor cannot sign in (Google, password, or an old session: `findActiveUser`, `findActiveUserByEmail` and `signInWithPassword` check it), and a test doctor cannot be used with "Entrar como". The admin can import, and can look at what came in with the read-only "Ver como", which in setup shows the records directly (the doctor fills in "Meus dados" after the start). "Iniciar consultório", on the user's page, ends the setup for good: the database refuses to change `started_at` once set. Accounts that existed before, and admins, count as started.
- **Only during setup the admin writes into a doctor's records.** This is the one exception to "admins only read" ([decision 0004](0004-users-admin.md)), and only through the import. The page checks the admin profile (`hooks.server.ts`), every import function checks again that the doctor is in setup, and the database refuses an import batch for a doctor that is not.
- **The file.** One Excel template (`/usuarios/modelo-importacao`) with three sheets: Pacientes (código, nome, nascimento, CPF, telefones, endereço, observações), Consultas (código do paciente, data, texto) and Medicacoes (código do paciente, medicamento, posologia, início, suspensão, outro médico). CSV also works, one file per sheet (UTF-8 or Windows-1252, semicolon or comma). Columns are matched ignoring case and accents, and a few common names are accepted. Dates as dd/mm/aaaa, aaaa-mm-dd or Excel dates; two-digit years are refused. Column definitions: `src/lib/dataImport.ts`.
- **Code, not CPF, links the sheets.** Each patient has a code from the earlier system, unique per doctor (`patients.import_code`). Consultations and medications refer to it, also across imports, so a large practice can be split into several files.
- **Everything or nothing.** Conferir reads and checks the files and writes nothing; it lists every error and warning by sheet and line. An error (missing name, impossible date, invalid CPF, unknown code...) blocks the whole import. A warning never does: no patient is ever skipped (Alex), a repeated CPF (in the file, or matching a patient the doctor already has) comes in and is shown as a possible duplicate on the patient's page.
- **Medications.** A name equal to a catalog entry (or to one of the doctor's own) is linked to it; any other name is registered as the doctor's own medication. Each medication starts on its start date and stops on its suspension date, at the consultation of that day, or at an "Alteração de prescrição" entry created for days without a consultation.
- **The file is never stored.** Confirming sends the same file again; the server checks its SHA-256 against the previewed one and checks everything again before writing, in one transaction. Only `import_batches` keeps who imported, when, the file names, size, hash and counts. Limit: 4 MB per import (Vercel's request limit).
- **No undo** (Alex). Imported records are ordinary records of the doctor, created by the admin, each with an `import` entry in the change history and a link to its batch. Import batches are never changed or deleted, except with a test doctor.

## Later

Other sources (Google Drive records, a photo turned into a consultation, exams, see [ideas](../ideas.md) 1, 2 and 7) could reuse the same steps: read into planned records, check and preview, confirm, batch record. They still need their own product decision and privacy review.
