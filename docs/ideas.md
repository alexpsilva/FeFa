# Ideas for later

Status: ideas only, recorded 2026-12-18. None of them is part of the first release or of the SvelteKit migration. Each needs a product decision in [product.md](product.md) (and a privacy review, since they move clinical content) before it is built.

1. **Import earlier records from Google Drive.** Let a doctor pull a patient's previous records that they already keep in Google Docs or as images in Google Drive into that patient's history.
2. **Create an encounter from a photo.** Instead of typing, the doctor uploads a photo (for example of a handwritten note), the text is extracted from the image, and the encounter form is filled in for the doctor to review and save.

Points to settle before either is built: the first release currently excludes file attachments and document storage; whether the original file or image is kept alongside the extracted text; which service reads the image and where it processes the data; and how the doctor reviews and corrects extracted text before it becomes part of the record.

3. **Print or export the prescription.** Export the prescription at a given moment as PDF or send it straight to print, using a template each doctor configures once (header with the doctor's name, footer with phone and address). Recorded 2026-12-18; see [decision 0003](decisions/0003-prescription.md). Built on 2026-12-21 with an image template marked by the doctor instead of a header and footer: see [decision 0006](decisions/0006-prescription-export.md).
4. **Self sign-up.** A landing page where people create their own FeFa account and manage it themselves. Recorded 2026-12-22 as a future idea only; until then the admin creates every account ([decision 0007](decisions/0007-password-login.md)).
