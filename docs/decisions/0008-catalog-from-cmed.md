# 0008: Fuller medication catalog from the CMED price list, with brand names

Date: 2026-12-22. Approved by Alex the same day (design first, then implementation).

## Context

The starting catalog ([decision 0003](0003-prescription.md)) had 130 generic names from the Rename basic list. Alex found it too thin: searching "Rivotril" found nothing (clonazepam was there, but search knew only generic names) and common medications such as escitalopram and sertralina were missing. The Rename alone does not fix this: it is the SUS list and leaves out many medications prescribed in private practice (escitalopram among them).

## Decision

- **Source.** The catalog is extended from the CMED/Anvisa "Lista de Preços de Medicamentos" (PMC list published 2026-12-09, about 27,000 presentations), public government data. Alex supplied the file because the build environment cannot download from Anvisa. The 130 earlier names stay as they are.
- **Which medications.** Single-ingredient medications sold in pharmacies (no hospital restriction), commercialised in 2025, not biological, not antineoplastic or immunosuppressant, offered by at least 6 laboratories; for each, the strengths and forms offered by at least 4 laboratories. A short list of common medications below those thresholds is always included (`scripts/cmed/always-include.txt`). A few specialist-only medications are left out. A new entry is skipped when the catalog already has the same substance, strength and kind of form. Result: 509 medications (379 new).
- **Names.** Generic name without the salt when it does not matter clinically ("Escitalopram 10 mg, comprimido revestido", not "Oxalato de escitalopram"); the salt stays in parentheses where it matters ("Metoprolol (succinato)"), as in the earlier catalog. Strength and form are rewritten from the CMED abbreviations.
- **Brand names.** New table `medication_brands`: brand names that lead to a catalog medication, up to 10 per medication, from the similar, new and reference products of the CMED list with that strength and form. The database accepts brand names only on catalog rows (no doctor) and refuses any change or delete, so they stay shared and read-only like the catalog. Search matches the name or a brand name; a suggestion found by brand shows the brand next to the generic name ("Clonazepam 2 mg, comprimido (Rivotril)"), and picking it records the generic name. A doctor who wants a brand name on the prescription registers it as their own medication, as before.
- **Search.** Names starting with the text come first, then brand names starting with it; strengths are listed in numeric order. A doctor's own medication with the same name as a catalog one is not suggested twice.
- **Data file.** `data/catalogo-inicial.txt` keeps one medication per line, now optionally followed by `|` and its brand names. `npm run catalog:migration` writes the migration that adds new names and brand names; removing a line removes nothing from the database.

## Consequences

- Existing prescriptions do not change: each item keeps the name as prescribed, and the migration only adds rows.
- Doctors stay isolated: brand names belong only to the shared catalog, and every search still filters by the doctor's id (tests in `tests/integration/medication-catalog.test.ts`).
- To refresh from a newer CMED list: `python3 scripts/cmed/export_pmc.py lista.xlsx pmc.tsv`, `python3 scripts/cmed/candidates.py pmc.tsv candidates.tsv`, `python3 scripts/cmed/merge_catalog.py candidates.tsv data/catalogo-inicial.txt scripts/cmed/always-include.txt 6 4 data/catalogo-novo.txt`, review the result, replace the data file and run `npm run catalog:migration`. The CMED file itself is not kept in the repository.
- Brand names come from the CMED list as published; a brand sold under several strengths appears on each of them.
