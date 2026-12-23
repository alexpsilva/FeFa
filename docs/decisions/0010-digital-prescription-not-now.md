# 0010: Valid digital prescription (receita digital): studied, not now

Date: 2026-12-23. Status: **not now** (Alex, 2026-12-23). For now FeFa only prints the prescription, which the doctor signs by hand. This file keeps what was found so the idea can be picked up later. Nothing here is built. Facts were read from the sources listed at the end on 2026-12-22 and 2026-12-23; check them again before starting, since these rules changed often in 2026.

## Why not now

Signing is solvable (see "Signing"), but two things sit outside the code:

- **The platform itself must be registered.** CFM Resolution 2.299/2021, art. 5: an institution offering an electronic prescription portal or platform must be registered with the CRM of where it is based, and name as technical director ("diretor técnico") a doctor registered with that CRM, who answers for the ethical side. The sole paragraph adds that it must tell its doctors in writing that it follows the CFM's rules. For FeFa this means a company (CNPJ) and a doctor as technical director, most likely at CREMERJ.
- **Doctors may not use a non-compliant platform.** Art. 12 forbids doctors from using portals or platforms that do not follow the resolution. The resolution does not say a prescription becomes invalid without the registration (a pharmacy checks the signature and the doctor's CRM), and it lists no penalty; the risk is an ethics case for the doctor and a broken duty for the company.
- **Not confirmed:** whether a tool used only by its own doctor, or a software-only company, falls under art. 5 (no official interpretation found; FeFa is built for several doctors, so it most likely counts as a platform). The CFM's company registration page covers companies that "provide and/or intermediate health care" and requires a medical technical director, without mentioning software companies or fees. To settle it: a formal query to CREMERJ (written opinion) or a health-law lawyer.
- **Valid's signing API has no public price** and its access request asks for a CNPJ.

## The printed prescription meanwhile

Lei 5.991/1973, art. 35 (current wording): a prescription is dispensed only if written in Portuguese, legibly and without abbreviations; with the patient's name and **home address** and how to take each medication; with the date, the professional's signature, the practice address and the professional registration number. A stamp is optional: CFM opinion 1/2014 asks only for the signature with clear identification and the CRM. FeFa's printed PDF (decision 0009) has the patient's name, optional CPF, date and medications with posology, but no patient address, and its default layout (no template) prints only the doctor's name, without CRM or practice address. A doctor's own pre-printed pad used as template usually carries those. Controlled prescriptions keep their own paper rules (two copies for special-control and antimicrobial prescriptions, Anvisa's model; notificações A, B, B2 printed by a print shop with numbering from health surveillance).

## What a valid digital prescription needs

- **Content** (CFM 2.299/2021, art. 2): doctor's name, CRM and address; RQE when tied to a specialty; patient's name and a legal document number; date **and time** of issue; the doctor's digital signature.
- **Signature** (art. 4): ICP-Brasil certificate, level NGS2, recognizable by the ITI validator or one offered by the CFM. Federal law (Lei 5.991/1973, art. 35, § 2 and § 3, as changed by Lei 14.063/2020) accepts an advanced or qualified signature for ordinary electronic prescriptions and requires qualified (ICP-Brasil) for special-control ones; the CFM rule for doctors asks ICP-Brasil for every document.
- **Platform duties** (arts. 3, 5, 8, 10, 11): secure transmission and LGPD; CRM registration with a technical director (above); check that the prescriber is a regular doctor (CFM national register, or CFM attribute certificates); a training program for doctors; never steer patients to a pharmacy.
- **Validator compatibility** (validar.iti.gov.br developer guide): PAdES ICP-Brasil, policy RB or RT, with DocMDP (P=2) so the validator does not show "indeterminate". PDF metadata with the document type OID `2.16.76.1.12.1.1` (prescrição de medicamento) and the doctor's CRM number `2.16.76.1.4.2.2.1` and UF `2.16.76.1.4.2.2.2`; without the type OID the validator does not treat the file as a health document. Optional QR code: a URL with `_format=application/validador-iti+json` and `_secretCode` (given by the patient) that answers JSON pointing to the signed PDF (401 for a wrong code, 404 when it does not exist).
- **CFM's free platform** (prescricaoeletronica.cfm.org.br) is only an issuing tool; the CFM does not approve or sign prescriptions. No public API for it was found.

## Controlled medications: Anvisa's SNCR

- The Sistema Nacional de Controle de Receituários (RDC 873/2024, RDC 1.000/2025) numbers and tracks controlled prescriptions from issue to dispensing. API available since 2026-10-01.
- **From 2026-10-30**, every electronic special-control prescription ("receita de controle especial") and retention prescription ("receita sujeita à retenção": antimicrobials, GLP-1) must be integrated with the SNCR. Notificações A, B, B2 (and retinoids, thalidomide) can be issued electronically only through integrated services. Paper stays valid and is not registered in the SNCR for now.
- **Integration** (Anvisa's integration Q&A): free; no company registration or homologation; OAuth 2.0/OIDC through Anvisa's Keycloak with the prescriber's own gov.br login, `session_id` exchanged for a JWT. Special-control and retention numbers come in blocks of 1,000 (up to 3 requests a month per class per CRM-UF, no prior approval); A/B/B2 numbers need a quota approved by the local health surveillance (batches of 10 to 50, 50 a day). Unused numbers cannot be reused, and there is no cancel endpoint; the platform tracks which numbers it used. The CNPJ in special-control and retention requests is that of the company maintaining the tool. Training environment: sncr-treinamento.anvisa.gov.br.
- **Signature and layout:** controlled prescriptions need a qualified ICP-Brasil signature and the official Anvisa layouts, unchanged; retention prescriptions accept an advanced (gov.br) or qualified signature.

## Proposed design (agreed only as a proposal, not approved)

Three phases. All permission checks stay on the server, and each doctor's data stays isolated.

**Phase 1: valid digital prescription, no controlled medications.**
- **Doctor's record** ("Meus dados"): CRM number, CRM UF, practice address and CPF required for digital prescriptions; RQE and phone optional. The CPF checks that the signing certificate belongs to the doctor. CRM checked against the CFM register (art. 8).
- **Patient:** CPF required only for a digital prescription; asked for at signing time if missing.
- **Digital layout:** header with doctor's name, CRM/UF, address and RQE; date and time of issue; the ITI metadata above; a "digitally signed" stamp. Suggested: the clean default layout, not the photo template, to keep files small.
- **Screens:** "Assinar digitalmente" next to "Baixar PDF"; signed prescriptions marked "Assinada" in "Receitas emitidas"; the unsigned print PDF still available. The button explains what is missing (doctor's data, patient's CPF) or refuses when the prescription has a controlled or retention item, offering paper.
- **Storage:** a signed PDF is immutable (fits `issued_prescriptions`, which already refuses updates and deletes). Store signing time and certificate details (subject, CPF, serial, issuer). Reuse a stored signed PDF only for the same prescription content.
- **Controlled items** need a flag in the catalog (Portaria 344 lists, antimicrobials, GLP-1) and on medications the doctor adds by hand.

**Phase 2:** ITI QR code with a secret code, served by a public route with long unguessable ids and rate limiting.

**Phase 3:** SNCR integration for controlled and retention prescriptions (official layouts, numbering, gov.br login).

## Signing

Never store a doctor's private key or certificate password in FeFa (rules out uploading an A1 file). A3 tokens need a desktop agent or paid browser extension and do not work on phones.

- **Recommended: cloud certificate through Valid's IntegraICP API.** The CFM gives doctors a free cloud ICP-Brasil certificate from Valid (VIDaaS app; one year, renewable four times). IntegraICP is one API for VIDaaS, BirdID, SafeID, SerproID and RemoteID (others than VIDaaS unlocked by Valid's sales team). Flow: `GET /authentications` with PKCE and a pre-registered `callback_uri` → the doctor approves in the app → `GET /credentials/{id}` → `POST /signatures` with SHA-256 digests (Base64) → RAW or CMS signature back; FeFa builds the PAdES PDF itself (prepare the PDF with a signature placeholder, hash, embed the CMS). Only the hash leaves FeFa; the key never leaves Valid. Authorization lasts up to 24 h (`clearance_lifetime`; `credential_lifetime` up to 168 h), so one approval covers a day of prescriptions. Access needs a "channel" key from Valid's health sales team; same endpoints for test and production; no SDK. **Price not public.**
- **Intermediary with a public price:** assinatura.online, qualified ICP-Brasil signing at R$ 59.90 per signer per month (one signer; less for more), unlimited documents, VIDaaS and BirdID; the doctor signs on its `sign_url` page, outside FeFa; API key + secret, HMAC-signed webhooks. Prescri offers a similar broker (30-day test key; price not visible).
- **Fallback with no integration:** the doctor downloads the PDF, signs it elsewhere and uploads the signed file, which FeFa checks before storing. Clumsy; not verified which tools a doctor would use.
- **Certificates for doctors:** free through the CFM; otherwise Valid's cloud e-CPF A3 starts at R$ 58.

## Open questions before picking this up

1. Does FeFa need CRM registration and a technical director (CREMERJ query or lawyer)? Who would be the company and the technical director?
2. Valid's price: per signature or monthly, a plan for a few doctors, does it require a CNPJ? Request form "Solicitar Acesso para API de Integração" on validcertificadora.com.br/pages/vidaas-health; sales contacts on validcertificadora.com.br/pages/psc-integracao-via-api.
3. CFM register check (art. 8): which CFM webservice and what agreement it needs.
4. Direct IntegraICP integration or an intermediary.

## Sources

- CFM Resolution 2.299/2021: https://abmes.org.br/public/arquivos/legislacoes/Resolucao-CFM-2299-2021-09-30.pdf
- Lei 5.991/1973, art. 35: https://www.planalto.gov.br/ccivil_03/Leis/L5991.htm
- ITI validator developer guide: https://validar.iti.gov.br/guia-desenvolvedor.html
- CFM free certificate: https://portal.cfm.org.br/noticias/cfm-inova-e-oferece-certificacao-digital-gratuito-aos-medicos-brasileiros
- CFM company registration: https://portal.cfm.org.br/servicos-para-empresas/inscricao-de-pessoa-juridica/
- Anvisa, SNCR API: https://www.gov.br/anvisa/pt-br/assuntos/noticias-anvisa/2026/anvisa-disponibiliza-api-do-sncr-para-integracao-de-sistemas-de-prescricao-eletronica
- Anvisa, SNCR integration Q&A: https://www.gov.br/anvisa/pt-br/assuntos/medicamentos/controlados/sncr/documentos-do-sncr/perguntas-e-respostas-sncr-2-0-integracao.pdf/@@display-file/file
- Anvisa, SNCR for pharmacies: https://www.gov.br/anvisa/pt-br/assuntos/noticias-anvisa/2026/SNCR-o-que-muda-para-farmacias-e-drogarias-com-o-novo-sistema-de-controle-de-receitas
- Valid IntegraICP FAQ: https://validcertificadora.com.br/pages/integraicp-faq
- Valid PSC integration: https://validcertificadora.com.br/pages/psc-integracao-via-api
- Valid VIDaaS Health: https://validcertificadora.com.br/pages/vidaas-health
- assinatura.online: https://assinatura.online/
