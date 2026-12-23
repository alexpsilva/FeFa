// Prescription templates and issued (exported) prescriptions. Like every record function, each
// one takes the signed-in doctor's id and only ever reads or uses that doctor's rows: another
// doctor's template, patient, encounter or PDF behaves like one that does not exist.
import { createHash } from 'node:crypto';
import { and, desc, eq } from 'drizzle-orm';
import { z } from 'zod';
import { currentPrescription, prescriptionAfter, type TimelineItem } from '#lib/prescription.ts';
import { formatCpf, formatDate, formatPhone } from '#lib/format.ts';
import { formatCrm, type DoctorProfile } from '#lib/doctorProfile.ts';
import type { Db } from './db';
import {
	issuedPrescriptions,
	PAPER_SIZES,
	prescriptionTemplates,
	users,
	type PaperSize,
	type TemplateAreas
} from './db/schema';
import { readImageInfo } from './images';
import { loadTimeline } from './prescriptions';
import { getPatient, isUuid } from './records';
import { areaBox, linesThatFit, renderPrescriptionPdf, type PrescriptionContent, type PrintedItem, type TemplateForPdf } from './prescriptionPdf';

export const MAX_IMAGE_BYTES = 4 * 1024 * 1024;
export const DEFAULT_FONT_SIZE = 12;
/** The medication area must hold at least this many lines at the chosen size. */
export const MIN_MEDICATION_LINES = 4;

// ---------------------------------------------------------------------------------------------
// Templates

const areaSchema = z
	.object({ x: z.number(), y: z.number(), w: z.number(), h: z.number() })
	.refine((a) => a.x >= 0 && a.y >= 0 && a.w >= 0.02 && a.h >= 0.02 && a.x + a.w <= 1.0001 && a.y + a.h <= 1.0001);

const areasSchema = z.object({
	medications: areaSchema,
	patient: areaSchema.nullable(),
	date: areaSchema.nullable()
});

export type TemplateInput = {
	/** A new image, or null to keep the current template's image. */
	image: Uint8Array | null;
	paper: string;
	fontSize: number;
	areas: unknown;
};

export class TemplateError extends Error {}

/** The doctor's current template (highest version), without the image bytes. */
export async function currentTemplate(db: Db, doctorId: string) {
	const [template] = await db
		.select({
			id: prescriptionTemplates.id,
			version: prescriptionTemplates.version,
			imageType: prescriptionTemplates.imageType,
			imageWidth: prescriptionTemplates.imageWidth,
			imageHeight: prescriptionTemplates.imageHeight,
			paper: prescriptionTemplates.paper,
			fontSize: prescriptionTemplates.fontSize,
			areas: prescriptionTemplates.areas,
			createdAt: prescriptionTemplates.createdAt
		})
		.from(prescriptionTemplates)
		.where(eq(prescriptionTemplates.doctorId, doctorId))
		.orderBy(desc(prescriptionTemplates.version))
		.limit(1);
	return template ?? null;
}

/** A template's image, only if the template is this doctor's. */
export async function templateImage(db: Db, doctorId: string, templateId: string) {
	if (!isUuid(templateId)) return null;
	const [row] = await db
		.select({ image: prescriptionTemplates.image, imageType: prescriptionTemplates.imageType })
		.from(prescriptionTemplates)
		.where(and(eq(prescriptionTemplates.id, templateId), eq(prescriptionTemplates.doctorId, doctorId)));
	return row ?? null;
}

async function fullTemplate(db: Db, doctorId: string) {
	const [row] = await db
		.select()
		.from(prescriptionTemplates)
		.where(eq(prescriptionTemplates.doctorId, doctorId))
		.orderBy(desc(prescriptionTemplates.version))
		.limit(1);
	return row ?? null;
}

/** Checks a template before it is saved; throws a TemplateError with a message for the doctor. */
function validate(input: { paper: string; fontSize: number; areas: unknown }, size: { width: number; height: number }) {
	if (!(PAPER_SIZES as readonly string[]).includes(input.paper)) throw new TemplateError('Escolha o papel: A4 ou A5.');
	const paper = input.paper as PaperSize;
	if (!Number.isInteger(input.fontSize) || input.fontSize < 8 || input.fontSize > 20) {
		throw new TemplateError('O tamanho da letra deve ficar entre 8 e 20.');
	}
	const parsed = areasSchema.safeParse(input.areas);
	if (!parsed.success) throw new TemplateError('Marque na imagem a área dos medicamentos.');
	const areas: TemplateAreas = parsed.data;
	const box = areaBox(areas.medications, { imageWidth: size.width, imageHeight: size.height, paper });
	if (linesThatFit(box.height, input.fontSize) < MIN_MEDICATION_LINES || box.width < input.fontSize * 12) {
		throw new TemplateError(
			'A área dos medicamentos ficou pequena para esse tamanho de letra. Aumente a área ou diminua a letra.'
		);
	}
	return { paper, fontSize: input.fontSize, areas };
}

/**
 * Saves the doctor's template as a new version. Earlier versions stay, so prescriptions issued
 * with them can still be found exactly as they were.
 */
export async function saveTemplate(db: Db, doctorId: string, input: TemplateInput) {
	return db.transaction(async (tx) => {
		const [previous] = await tx
			.select()
			.from(prescriptionTemplates)
			.where(eq(prescriptionTemplates.doctorId, doctorId))
			.orderBy(desc(prescriptionTemplates.version))
			.limit(1)
			.for('update');
		let image: { bytes: Uint8Array; type: 'image/png' | 'image/jpeg'; width: number; height: number };
		if (input.image) {
			if (input.image.byteLength > MAX_IMAGE_BYTES) throw new TemplateError('A imagem deve ter até 4 MB.');
			const info = readImageInfo(input.image);
			if (!info) throw new TemplateError('Envie uma imagem PNG ou JPG.');
			if (info.width < 300 || info.height < 300) throw new TemplateError('A imagem é pequena demais: use pelo menos 300 pixels de cada lado.');
			if (info.width > 10000 || info.height > 10000) throw new TemplateError('A imagem é grande demais: use até 10.000 pixels de cada lado.');
			image = { bytes: input.image, type: info.type, width: info.width, height: info.height };
		} else if (previous) {
			image = { bytes: previous.image, type: previous.imageType, width: previous.imageWidth, height: previous.imageHeight };
		} else {
			throw new TemplateError('Escolha a imagem do seu receituário.');
		}
		const checked = validate(input, image);
		const [saved] = await tx
			.insert(prescriptionTemplates)
			.values({
				doctorId,
				version: (previous?.version ?? 0) + 1,
				image: image.bytes,
				imageType: image.type,
				imageWidth: image.width,
				imageHeight: image.height,
				...checked,
				createdBy: doctorId
			})
			.returning({ id: prescriptionTemplates.id, version: prescriptionTemplates.version });
		return saved;
	});
}

function forPdf(t: {
	image: Uint8Array;
	imageType: 'image/png' | 'image/jpeg';
	imageWidth: number;
	imageHeight: number;
	paper: PaperSize;
	fontSize: number;
	areas: TemplateAreas;
}): TemplateForPdf {
	return { image: t.image, imageType: t.imageType, imageWidth: t.imageWidth, imageHeight: t.imageHeight, paper: t.paper, fontSize: t.fontSize, areas: t.areas };
}

/** "Ver exemplo": the doctor's current template filled with a fictional prescription. Not saved. */
export async function samplePdf(db: Db, doctorId: string, today: string) {
	const template = await fullTemplate(db, doctorId);
	if (!template) return null;
	const content: PrescriptionContent = {
		patientName: 'Paciente de Exemplo da Silva',
		patientAddress: 'Rua das Flores, 123, apto 45, Centro, Rio de Janeiro - RJ',
		patientCpf: '123.456.789-09',
		date: formatDate(today),
		items: [
			{ medicationName: 'Losartana potássica 50 mg, comprimido', dosage: 'Tomar 1 comprimido pela manhã.', endsOn: null, fromOtherDoctor: false, otherDoctorName: null },
			{ medicationName: 'Metformina 850 mg, comprimido', dosage: 'Tomar 1 comprimido após o almoço e 1 após o jantar.', endsOn: null, fromOtherDoctor: false, otherDoctorName: null },
			{ medicationName: 'Amoxicilina 500 mg, cápsula', dosage: 'Tomar 1 cápsula de 8 em 8 horas.', endsOn: today, fromOtherDoctor: false, otherDoctorName: null }
		],
		otherDoctorItems: []
	};
	return renderPrescriptionPdf(forPdf(template), content, { title: 'Receita de exemplo' });
}

// ---------------------------------------------------------------------------------------------
// Exporting

export type ExportOptions = {
	/** Export the prescription right after this encounter; null for "Prescrição atual". */
	encounterId: string | null;
	includeOtherDoctors: boolean;
	today: string;
};

export type ExportRefusal = { exportError: string; needsAddress?: true };

/** Lei 5.991/1973, art. 35: the prescription carries the patient's address (Alex, 2026-12-23). */
export const NEEDS_ADDRESS = 'Para gerar a receita, cadastre o endereço do paciente. A lei pede o endereço na receita.';

const printed = (i: TimelineItem): PrintedItem => ({
	medicationName: i.medicationName,
	dosage: i.dosage,
	endsOn: i.endsOn,
	fromOtherDoctor: i.fromOtherDoctor,
	otherDoctorName: i.otherDoctorName
});

/**
 * Exports a patient's prescription with the doctor's current template, or in the default layout
 * (blank A4 headed by the doctor's name, CRM, office address and phone) when the doctor has no
 * template. Refused while the patient has no address, which the law asks for on the prescription. When the same
 * prescription was already exported (same patient name, address and CPF, date, medications, template version or
 * default layout with the same doctor's name, and options), returns that stored PDF instead of
 * making a new one. Returns the issued prescription's id, or a refusal with a message for the
 * doctor.
 */
export async function exportPrescription(
	db: Db,
	doctorId: string,
	patientId: string,
	options: ExportOptions
): Promise<{ id: string; reused: boolean } | ExportRefusal | null> {
	const patient = await getPatient(db, doctorId, patientId);
	if (!patient) return null;
	if (options.encounterId !== null && !isUuid(options.encounterId)) return null;
	const patientAddress = patient.address?.trim();
	if (!patientAddress) return { exportError: NEEDS_ADDRESS, needsAddress: true };
	const timeline = await loadTimeline(db, doctorId, patient.id);
	let items: TimelineItem[];
	let prescribedOn: string;
	if (options.encounterId) {
		const encounter = timeline.encounters.find((e) => e.id === options.encounterId);
		if (!encounter) return null;
		items = prescriptionAfter(timeline, encounter.id);
		prescribedOn = encounter.occurredOn;
	} else {
		items = currentPrescription(timeline, options.today);
		prescribedOn = options.today;
	}
	const own = items.filter((i) => !i.fromOtherDoctor).map(printed);
	const other = options.includeOtherDoctors ? items.filter((i) => i.fromOtherDoctor).map(printed) : [];
	if (own.length + other.length === 0) {
		return { exportError: 'Não há medicamentos para imprimir nesta prescrição.' };
	}
	const template = await fullTemplate(db, doctorId);
	// The default layout prints the doctor's name, CRM, office address and phone; a template's
	// receituário already has them
	const doctor = template ? null : await doctorHeader(db, doctorId);

	const content: PrescriptionContent = {
		...(doctor !== null && { doctorName: doctor.name, doctorDetails: doctor.details }),
		patientName: patient.name,
		patientAddress,
		patientCpf: patient.cpf ? formatCpf(patient.cpf) : null,
		date: formatDate(prescribedOn),
		items: own,
		otherDoctorItems: other
	};
	const contentHash = createHash('sha256')
		.update(
			JSON.stringify({
				// 2: name without "Paciente:", CPF, other doctors' medications without a heading
				// 3: patient's address; doctor's CRM, office address and phone in the default layout
				v: 3,
				templateId: template?.id ?? null,
				encounterId: options.encounterId,
				prescribedOn,
				includeOtherDoctors: options.includeOtherDoctors,
				content
			})
		)
		.digest('hex');

	const findSame = async () => {
		const [row] = await db
			.select({ id: issuedPrescriptions.id })
			.from(issuedPrescriptions)
			.where(and(eq(issuedPrescriptions.doctorId, doctorId), eq(issuedPrescriptions.contentHash, contentHash)));
		return row;
	};
	const same = await findSame();
	if (same) return { id: same.id, reused: true };

	const pdf = await renderPrescriptionPdf(template && forPdf(template), content, {
		title: `Receita · ${patient.name} · ${content.date}`
	});
	const [inserted] = await db
		.insert(issuedPrescriptions)
		.values({
			doctorId,
			patientId: patient.id,
			encounterId: options.encounterId,
			templateId: template?.id ?? null,
			prescribedOn,
			includesOtherDoctors: options.includeOtherDoctors,
			content,
			contentHash,
			pdf: pdf.bytes,
			pdfBytes: pdf.bytes.byteLength,
			pages: pdf.pages,
			createdBy: doctorId
		})
		.onConflictDoNothing({ target: [issuedPrescriptions.doctorId, issuedPrescriptions.contentHash] })
		.returning({ id: issuedPrescriptions.id });
	if (inserted) return { id: inserted.id, reused: false };
	// The same export was saved a moment ago by another request
	const raced = await findSame();
	return raced ? { id: raced.id, reused: true } : null;
}

/** The default layout's header: the doctor's name, then "CRM-RJ 123456", office address and phone. */
async function doctorHeader(db: Db, doctorId: string) {
	const [row] = await db
		.select({ name: users.name, crmNumber: users.crmNumber, crmUf: users.crmUf, officeAddress: users.officeAddress, phone: users.phone })
		.from(users)
		.where(eq(users.id, doctorId));
	if (!row) return { name: '', details: [] };
	return { name: row.name, details: doctorDetails(row) };
}

export function doctorDetails(p: DoctorProfile): string[] {
	const details: string[] = [];
	if (p.crmNumber && p.crmUf) details.push(formatCrm(p.crmUf, p.crmNumber));
	if (p.officeAddress?.trim()) details.push(p.officeAddress.trim());
	if (p.phone) details.push(`Tel. ${formatPhone(p.phone)}`);
	return details;
}

/** The patient's issued prescriptions, newest first, without the PDF bytes. */
export async function issuedForPatient(db: Db, doctorId: string, patientId: string) {
	if (!isUuid(patientId)) return [];
	return db
		.select({
			id: issuedPrescriptions.id,
			encounterId: issuedPrescriptions.encounterId,
			prescribedOn: issuedPrescriptions.prescribedOn,
			includesOtherDoctors: issuedPrescriptions.includesOtherDoctors,
			pages: issuedPrescriptions.pages,
			createdAt: issuedPrescriptions.createdAt
		})
		.from(issuedPrescriptions)
		.where(and(eq(issuedPrescriptions.doctorId, doctorId), eq(issuedPrescriptions.patientId, patientId)))
		.orderBy(desc(issuedPrescriptions.createdAt));
}

/** One issued prescription's PDF, only if it is this doctor's and this patient's. */
export async function issuedPdf(db: Db, doctorId: string, patientId: string, issuedId: string) {
	if (!isUuid(patientId) || !isUuid(issuedId)) return null;
	const [row] = await db
		.select({
			pdf: issuedPrescriptions.pdf,
			prescribedOn: issuedPrescriptions.prescribedOn,
			content: issuedPrescriptions.content
		})
		.from(issuedPrescriptions)
		.where(
			and(
				eq(issuedPrescriptions.id, issuedId),
				eq(issuedPrescriptions.doctorId, doctorId),
				eq(issuedPrescriptions.patientId, patientId)
			)
		);
	return row ?? null;
}
