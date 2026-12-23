# 0003: Prescription and medication history

Status: Agreed with Alex on 2026-12-18 and implemented on the `prescricao-medicamentos` branch. Changes the product scope in [product.md](../product.md): medications and prescriptions are now part of FeFa.

## Context

Doctors spend much of their day keeping track of the medications a patient takes compared with what they took before. The doctor must see clearly what the patient takes at any moment of their history, see the current prescription at a glance, and change it over time (for example, after a given encounter the patient stopped A and B and started C). "Prescrição" means the set of medications the patient takes at a given moment.

## Decisions

- **Every change belongs to an encounter.** The encounter form has a "Prescrição" section. Each medication the patient arrived with can be kept, have its dose changed, or be stopped, and new medications can be added. "Alterar prescrição" on the patient page opens a new encounter dated today (since [decision 0009](0009-prescription-change-and-printed-patient.md), a short "prescription change" entry with only the date and the prescription). The encounter text may be empty when the encounter changes the prescription.
- **Items with a start and a stop.** A prescription item (`prescription_items`) is taken from the encounter that started it until the encounter that stopped it, or until its optional planned last day ("tomar até"). A dose change stops the item and starts a new one that points back to it (`replaces_id`), so the history reads "Losartana 50 mg → 100 mg". The prescription at any moment is derived from these intervals ([src/lib/prescription.ts](../../src/lib/prescription.ts)), so editing an earlier encounter carries forward on its own. Encounters on the same day are ordered by when they were recorded.
- **Corrections versus decisions.** Correcting an item (a typo, the posology) edits it in place and keeps the previous version in `audit_events`. A new clinical decision always starts or stops items, so the history is never rewritten.
- **Conflicts with later encounters.** An encounter cannot stop or change a medication that a later encounter already changed, and an encounter date cannot move so that a medication would be stopped before it started. The doctor is told which encounter to adjust first.
- **History in the encounter list.** There is no separate history screen. Each encounter in the patient's list shows what it changed (started, changed, stopped) and "Ver prescrição após esta consulta" with the full prescription at that moment. This is the base for printing later.
- **Medication names.** A shared, read-only starting catalog of generic names (`medications` rows with no doctor), loaded by migrations from [data/catalogo-inicial.txt](../../data/catalogo-inicial.txt), feeds the suggestions from a doctor's first visit. When a name is not there, the doctor registers it ("Cadastrar como novo medicamento"); that medication is visible to that doctor only. Each item also keeps the name as prescribed, so later catalog changes never alter past prescriptions. To add names to the catalog, edit the data file and run `npm run catalog:migration`.
- **Posology.** One free-text field per item, the instruction that goes next to the medication on a printed prescription.
- **Medications from other doctors.** Medications the patient already takes from other doctors are part of the prescription, marked "outro médico", with the prescriber's name if the doctor wants.
- **Deleting an encounter.** Deleting an encounter undoes what it changed in the prescription: medications it started leave the prescription and medications it stopped come back. A prominent warning lists those changes and says the deletion cannot be undone. Under the hood it is a soft delete (rows are kept). The deletion is refused while a later encounter changed a medication this encounter started.
- **Isolation between doctors.** Like patients and encounters, every prescription query takes the doctor's id. The database also refuses rows that mix doctors: composite foreign keys tie a prescription item's patient and encounters, and an encounter's patient, to the same doctor, and a trigger refuses a medication registered by another doctor. Tests at the data, HTTP and database levels check that one doctor never sees, uses or changes another doctor's medications or prescriptions.

## Later

- Printing or exporting the prescription at a given moment as PDF, using a template each doctor configures (header with their name, footer with phone and address). Whether medications from other doctors appear on it is still to be decided.
- The starting catalog was written without the official Rename 2024 file at hand (the build environment could not download it) and should be checked against it. It was extended from the CMED price list, with brand names, in [decision 0008](0008-catalog-from-cmed.md).
