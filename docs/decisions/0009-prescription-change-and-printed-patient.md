# 0009: Prescription changes without a consultation, and the printed patient and other doctors

Date: 2026-12-23. Approved by Alex the same day (design first, then implementation).

## Context

"Alterar prescrição" on the patient page opened a whole new consultation ([decision 0003](0003-prescription.md)). For the doctor this was confusing: they asked to change the prescription and got a consultation form. In the exported prescription ([decision 0006](0006-prescription-export.md)), Alex also wanted the patient's name without the "Paciente:" label, the patient's CPF, and other doctors' medications printed like the doctor's own.

## Decision

- **Prescription change entries.** "Alterar prescrição" opens its own screen with only the date ("Data da alteração") and the prescription section. It saves an entry in the patient's timeline marked `encounters.kind = 'prescription_change'` (ordinary consultations are `'consultation'`). The entry has no text; the database refuses a note on it. Something in the prescription must change for it to be saved. Apart from that it is an encounter like any other: it drives the prescription history, export ("após a alteração de prescrição de …") and deletion (which undoes its changes) exactly as in decision 0003, so no rule was duplicated.
- **In the list.** The entry shows in the patient's list under its date with the label "Alteração de prescrição". "Editar" opens the same short form; the kind never changes. "Nova consulta" keeps its prescription section.
- **Earlier entries.** The migration marks as prescription changes the existing encounters with no text that changed the prescription, since they were made from "Alterar prescrição".
- **Printed patient.** The patient's name is printed alone, and "CPF 000.000.000-00" on the next line when a CPF is registered. In a template's patient area with room for only one line, the CPF follows the name on the same line. CPF stays optional here; the separate proposal for a valid digital prescription would make it required only for that.
- **Other doctors' medications.** When included, they are numbered after the doctor's own and printed the same way, each ending with "Conforme prescrito por" and the other doctor's name ("outro médico" when no name was registered). The separate heading is gone.
- **Issued PDFs.** Issued prescriptions stay exactly as they were printed. The content hash changed version, so the next export of the same prescription makes a new PDF in the new layout instead of reusing the old one.
