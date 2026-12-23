# 0006: Exporting the prescription as PDF over the doctor's template

Status: Agreed with Alex on 2026-12-20 and 2026-12-21, implemented on the `exportacao-receitas` branch. Extends [0003](0003-prescription.md). Changes the product scope in [product.md](../product.md): FeFa now stores template images and the PDFs it generates.

## Context

A doctor prints prescriptions on their own receituário. FeFa should export the prescription as of any moment (the current one, or the one after any encounter) as a PDF or straight to the printer, laid over an image of that receituário, without ever writing over what is printed on it.

## Decisions

- **Template.** On "Modelo de receita" (`/modelo-receita`) the doctor uploads a PNG or JPG (up to 4 MB; the browser shrinks large photos to a JPEG before sending), picks A4 or A5 and the letter size (8 to 20 pt), and drags rectangles over the image: the medication area (required), and optional areas for the patient's name and the date. Without those two, they go at the top of the medication area. Areas are stored as fractions of the image. The server reads the file's real type and size from its bytes, and refuses a medication area too small for four lines at the chosen size.
- **Versions.** A template is never changed: saving creates a new version (`prescription_templates.version`). An issued prescription points at the version it used.
- **Letter size is the doctor's.** Text is never shrunk to fit. A list that does not fit continues on more pages with the same template, numbered "Página 1 de 2".
- **PDF made on the server** with `pdf-lib` (plain JavaScript, no other service), so text sits in the same place in every browser and on paper. The image keeps its proportions, centered on the page; the areas follow it. Text uses the standard Helvetica font, which covers Portuguese; any character it lacks prints as "?".
- **Without a template** (Alex, 2026-12-22), "Baixar PDF" and "Imprimir" still work, in a default layout: a blank A4 page with the doctor's name at the top, then the patient, the date and the numbered medications at 12 pt, with 2 cm margins. The issued prescription has no template (`template_id` null) and its content keeps the printed doctor's name, so the same rules apply: it is kept, reused while nothing changes, and a new PDF is made once the doctor saves a template or changes name. "Prescrição atual" links to "Modelo de receita" while the doctor has none.
- **Content.** Patient's name, the date (the encounter's date, or today's for "Prescrição atual") and the numbered medications with their posology and "Tomar até" date.
- **Medications from other doctors** are left out by default. A box at export ("Incluir medicamentos de outros médicos") adds them in a separate section, each with the prescriber's name when known (since [decision 0009](0009-prescription-change-and-printed-patient.md), numbered after the doctor's own with "Conforme prescrito por …", and the patient printed as name and CPF without a label).
- **Every exported PDF is kept** (`issued_prescriptions.pdf`), exactly as generated, for traceability (Alex, 2026-12-21). An export of a prescription that has not changed since (same patient name, date, medications, template version and options, hashed as `content_hash`) returns the stored file instead of making a new one. Issued prescriptions are listed on the patient's page ("Receitas emitidas") and under each encounter, and are never changed or deleted (database triggers), test doctors aside.
- **Printing.** "Imprimir" loads the PDF in a hidden frame and opens the print dialog on a computer; on a phone, or without JavaScript, the PDF opens and is printed from there. Only these PDFs may be framed by FeFa's own pages (`X-Frame-Options: SAMEORIGIN`).
- **Isolation.** Templates and issued prescriptions carry the doctor's id; every query filters by it, and composite foreign keys refuse an issued prescription whose patient, encounter or template belongs to another doctor. In read-only "Ver como" an admin can open the doctor's template and issued PDFs (each one recorded) but cannot export or save. Deleting a test doctor deletes their templates and issued prescriptions.

## Storage

Each kept PDF is roughly the size of the template image (about 0.3 to 0.5 MB with a photo; much less with a clean scan). On Neon's free plan (1 GB per project, October 2026) that is about 2,000 to 3,000 prescriptions before a paid plan is needed. Re-exporting an unchanged prescription stores nothing new.

## Not now

- Controlled-substance forms (notificação de receita, receita de controle especial) and digitally signed prescriptions (ICP-Brasil). The PDF is for printing and signing by hand.
- PDF templates (only PNG and JPG images).
