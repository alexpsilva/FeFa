// Builds the prescription PDF on the server: the doctor's template image fills the page, and the
// text goes only inside the areas the doctor marked on it. The text keeps the size the doctor
// chose; a list that does not fit continues on another page with the same template.
//
// A doctor without a template gets the default layout: a blank A4 page with the doctor's name,
// CRM, office address and phone at the top, then the patient, the date and the numbered
// medications (Alex, 2026-12-22 and 2026-12-23). The patient's name, address and CPF are printed
// with or without a template (Lei 5.991/1973, art. 35).
//
// The layout (wrapping and pages) is pure and unit tested; renderPrescriptionPdf draws it with
// pdf-lib.
import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFPage } from 'pdf-lib';
import type { PaperSize, TemplateArea, TemplateAreas } from './db/schema';

/** Page sizes in PDF points (1/72 inch). */
export const PAGE_SIZES: Record<PaperSize, { width: number; height: number }> = {
	A4: { width: 595.28, height: 841.89 },
	A5: { width: 419.53, height: 595.28 }
};

export const LINE_HEIGHT = 1.3;
/** Space before each medication, as a share of a line. */
const ITEM_GAP = 0.4;

export type PrintedItem = {
	medicationName: string;
	dosage: string | null;
	endsOn: string | null;
	fromOtherDoctor: boolean;
	otherDoctorName: string | null;
};

export type PrescriptionContent = {
	/** Printed at the top of the default layout; absent with a template (the receituário has it). */
	doctorName?: string;
	/** Under the name in the default layout: "CRM-RJ 123456", the office address, the phone. */
	doctorDetails?: string[];
	patientName: string;
	/** The patient's address; absent only in PDFs issued before it was required. */
	patientAddress?: string | null;
	/** The patient's CPF, already formatted (000.000.000-00); absent or null when not registered. */
	patientCpf?: string | null;
	/** The printed date, already formatted (dd/mm/aaaa). */
	date: string;
	/** This doctor's medications. */
	items: PrintedItem[];
	/** Medications from other doctors; empty unless the doctor chose to include them. */
	otherDoctorItems: PrintedItem[];
};

export type TemplateForPdf = {
	image: Uint8Array;
	imageType: 'image/jpeg' | 'image/png';
	imageWidth: number;
	imageHeight: number;
	paper: PaperSize;
	fontSize: number;
	areas: TemplateAreas;
};

// ---------------------------------------------------------------------------------------------
// Layout

export type Line = { text: string; bold: boolean; indent: number };
/** Lines that should stay on the same page when they can (one medication, or a heading). */
export type Block = { lines: Line[]; gapBefore: boolean };

export type Measure = (text: string, bold: boolean) => number;

/** Splits text into lines no wider than width, breaking very long words if needed. */
export function wrapText(text: string, width: number, measure: Measure, bold = false): string[] {
	const words = text.split(/\s+/).filter(Boolean);
	if (words.length === 0) return [];
	const lines: string[] = [];
	let current = '';
	const push = () => {
		if (current) lines.push(current);
		current = '';
	};
	for (let word of words) {
		const candidate = current ? `${current} ${word}` : word;
		if (measure(candidate, bold) <= width) {
			current = candidate;
			continue;
		}
		push();
		// A single word wider than the line is cut into pieces that fit
		while (measure(word, bold) > width && word.length > 1) {
			let cut = word.length - 1;
			while (cut > 1 && measure(word.slice(0, cut), bold) > width) cut -= 1;
			lines.push(word.slice(0, cut));
			word = word.slice(cut);
		}
		current = word;
	}
	push();
	return lines;
}

function formatEndsOn(iso: string) {
	const [y, m, d] = iso.split('-');
	return `${d}/${m}/${y}`;
}

/**
 * What identifies the patient: the name with no label, the address, and "CPF 000.000.000-00" when
 * registered.
 */
export function patientLines(content: PrescriptionContent): string[] {
	const lines = [content.patientName];
	if (content.patientAddress) lines.push(content.patientAddress);
	if (content.patientCpf) lines.push(`CPF ${content.patientCpf}`);
	return lines;
}

/** The name and CPF in an area with room for `fit` lines: the CPF on its own line, or after the name. */
function nameAndCpfLines(content: PrescriptionContent, width: number, fit: number, measure: Measure): string[] {
	const name = content.patientName;
	const cpf = content.patientCpf ? `CPF ${content.patientCpf}` : null;
	const nameLines = wrapText(name, width, measure);
	if (cpf && nameLines.length + 1 <= fit) return [...nameLines, cpf];
	return wrapText(cpf ? `${name} · ${cpf}` : name, width, measure).slice(0, fit);
}

/**
 * The template's patient area, with room for `fit` lines: the name, the address, then the CPF on
 * its own line (or after the name when there is no room for it). The address is never cut: when
 * it does not fit whole, `addressOverflow` says it goes at the top of the medication area instead.
 */
export function patientAreaLayout(
	content: PrescriptionContent,
	width: number,
	fit: number,
	measure: Measure
): { lines: string[]; addressOverflow: boolean } {
	const address = content.patientAddress ? wrapText(content.patientAddress, width, measure) : [];
	const whole = (): { lines: string[]; addressOverflow: boolean } => ({
		lines: nameAndCpfLines(content, width, fit, measure),
		addressOverflow: address.length > 0
	});
	if (address.length === 0) return whole();
	const room = fit - address.length;
	const nameLines = wrapText(content.patientName, width, measure);
	if (nameLines.length > room) return whole();
	if (!content.patientCpf) return { lines: [...nameLines, ...address], addressOverflow: false };
	const cpf = `CPF ${content.patientCpf}`;
	if (nameLines.length + 1 <= room) return { lines: [...nameLines, ...address, cpf], addressOverflow: false };
	const folded = wrapText(`${content.patientName} · ${cpf}`, width, measure);
	if (folded.length <= room) return { lines: [...folded, ...address], addressOverflow: false };
	return whole();
}

/** The lines printed in the template's patient area (see patientAreaLayout). */
export function patientAreaLines(content: PrescriptionContent, width: number, fit: number, measure: Measure): string[] {
	return patientAreaLayout(content, width, fit, measure).lines;
}

/** The medication list as blocks: one per medication, numbered, posology indented under it. */
export function medicationBlocks(content: PrescriptionContent, width: number, measure: Measure, fontSize: number): Block[] {
	const indent = fontSize * 1.5;
	const blocks: Block[] = [];
	let n = 0;
	const itemBlock = (item: PrintedItem, other: boolean): Block => {
		n += 1;
		const lines: Line[] = [];
		for (const text of wrapText(`${n}. ${item.medicationName}`, width, measure, true)) {
			lines.push({ text, bold: true, indent: 0 });
		}
		const details: string[] = [];
		if (item.dosage) details.push(...item.dosage.split(/\r?\n/));
		if (item.endsOn) details.push(`Tomar até ${formatEndsOn(item.endsOn)}`);
		if (other) details.push(`Conforme prescrito por ${item.otherDoctorName || 'outro médico'}`);
		for (const detail of details) {
			for (const text of wrapText(detail, width - indent, measure)) lines.push({ text, bold: false, indent });
		}
		return { lines, gapBefore: true };
	};
	// Other doctors' medications look like the doctor's own, numbered after them, each ending with
	// who prescribed it (Alex, 2026-12-23)
	for (const item of content.items) blocks.push(itemBlock(item, false));
	for (const item of content.otherDoctorItems) blocks.push(itemBlock(item, true));
	return blocks;
}

export type PageLayout = { lines: { line: Line; y: number }[] };

/**
 * Places blocks on pages, each page offering `height` points. A block goes whole to the next
 * page when it does not fit, unless it is taller than a page, in which case it is split.
 * `y` is the distance from the top of the area to the top of the line.
 */
export function paginate(blocks: Block[], height: number, lineHeight: number): PageLayout[] {
	const gap = lineHeight * ITEM_GAP;
	const pages: PageLayout[] = [{ lines: [] }];
	let y = 0;
	const page = () => pages[pages.length - 1];
	const newPage = () => {
		pages.push({ lines: [] });
		y = 0;
	};
	for (const block of blocks) {
		const before = block.gapBefore && page().lines.length > 0 ? gap : 0;
		const blockHeight = block.lines.length * lineHeight;
		if (page().lines.length > 0 && y + before + blockHeight > height && blockHeight <= height) newPage();
		y += block.gapBefore && page().lines.length > 0 ? gap : 0;
		for (const line of block.lines) {
			if (y + lineHeight > height && page().lines.length > 0) newPage();
			page().lines.push({ line, y });
			y += lineHeight;
		}
	}
	return pages;
}

// ---------------------------------------------------------------------------------------------
// Drawing

/** Where an area sits on the page, in PDF points (origin at the bottom left). */
export type Box = { x: number; top: number; width: number; height: number };

/** The image keeps its proportions and is centered on the page; areas follow the image. */
export function areaBox(area: TemplateArea, template: Pick<TemplateForPdf, 'imageWidth' | 'imageHeight' | 'paper'>): Box {
	const page = PAGE_SIZES[template.paper];
	const image = imageBox(template);
	return {
		x: image.x + area.x * image.width,
		top: page.height - (image.y + area.y * image.height),
		width: area.w * image.width,
		height: area.h * image.height
	};
}

/** The image's place on the page: fitted inside it, centered. `y` measured from the page top. */
export function imageBox(template: Pick<TemplateForPdf, 'imageWidth' | 'imageHeight' | 'paper'>) {
	const page = PAGE_SIZES[template.paper];
	const scale = Math.min(page.width / template.imageWidth, page.height / template.imageHeight);
	const width = template.imageWidth * scale;
	const height = template.imageHeight * scale;
	return { x: (page.width - width) / 2, y: (page.height - height) / 2, width, height };
}

/**
 * How many lines of text fit in the medication area. A template is accepted only when the area
 * fits a useful number of lines at the chosen size.
 */
export function linesThatFit(areaHeight: number, fontSize: number) {
	return Math.floor(areaHeight / (fontSize * LINE_HEIGHT));
}

/** Characters the standard PDF fonts cannot draw become "?" (they cover Portuguese fully). */
function printable(font: PDFFont) {
	const cache = new Map<string, boolean>();
	return (text: string) =>
		[...text.replace(/[\t\r\n]+/g, ' ').replace(/→/g, '->')]
			.map((ch) => {
				let ok = cache.get(ch);
				if (ok === undefined) {
					try {
						font.encodeText(ch);
						ok = true;
					} catch {
						ok = false;
					}
					cache.set(ch, ok);
				}
				return ok ? ch : '?';
			})
			.join('');
}

const INK = rgb(0.07, 0.07, 0.07);
const RULE = rgb(0.6, 0.6, 0.6);

/** The default layout (no template): A4, 2 cm margins, the letter size used for templates by default. */
export const DEFAULT_LAYOUT = { paper: 'A4' as PaperSize, margin: 56.69, fontSize: 12, doctorNameSize: 16, doctorDetailsSize: 10 };

export type RenderedPdf = { bytes: Uint8Array; pages: number };

/**
 * Renders the prescription over the doctor's template, or in the default layout when `template`
 * is null.
 */
export async function renderPrescriptionPdf(
	template: TemplateForPdf | null,
	content: PrescriptionContent,
	meta: { title: string }
): Promise<RenderedPdf> {
	const pdf = await PDFDocument.create();
	pdf.setTitle(meta.title);
	pdf.setCreator('FeFa');
	pdf.setProducer('FeFa');
	const regular = await pdf.embedFont(StandardFonts.Helvetica);
	const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
	const clean = printable(regular);
	const size = template?.fontSize ?? DEFAULT_LAYOUT.fontSize;
	const lineHeight = size * LINE_HEIGHT;
	const measure: Measure = (text, isBold) => (isBold ? bold : regular).widthOfTextAtSize(clean(text), size);
	const pageSize = PAGE_SIZES[template?.paper ?? DEFAULT_LAYOUT.paper];

	let medsBox: Box;
	let patientBox: Box | null = null;
	let dateBox: Box | null = null;
	/** Draws what is under the text on every page: the template image, or the doctor's name. */
	let background: (page: PDFPage) => void;
	if (template) {
		const image = template.imageType === 'image/png' ? await pdf.embedPng(template.image) : await pdf.embedJpg(template.image);
		medsBox = areaBox(template.areas.medications, template);
		patientBox = template.areas.patient ? areaBox(template.areas.patient, template) : null;
		dateBox = template.areas.date ? areaBox(template.areas.date, template) : null;
		const placed = imageBox(template);
		background = (page) =>
			page.drawImage(image, {
				x: placed.x,
				y: pageSize.height - placed.y - placed.height,
				width: placed.width,
				height: placed.height
			});
	} else {
		const { margin, doctorNameSize, doctorDetailsSize } = DEFAULT_LAYOUT;
		const width = pageSize.width - 2 * margin;
		const nameLines = wrapText(content.doctorName ?? '', width, (text) => bold.widthOfTextAtSize(clean(text), doctorNameSize), true).slice(0, 2);
		const nameLineHeight = doctorNameSize * LINE_HEIGHT;
		// CRM, office address and phone under the name, in smaller letters (an address keeps all its lines)
		const detailLines = (content.doctorDetails ?? []).flatMap((text) =>
			wrapText(text, width, (t) => regular.widthOfTextAtSize(clean(t), doctorDetailsSize))
		);
		const detailLineHeight = doctorDetailsSize * LINE_HEIGHT;
		const detailsTop = pageSize.height - margin - nameLines.length * nameLineHeight - (detailLines.length ? 2 : 0);
		const ruleY = detailsTop - detailLines.length * detailLineHeight - 8;
		const top = ruleY - lineHeight * 1.5;
		medsBox = { x: margin, top, width, height: top - margin };
		background = (page) => {
			nameLines.forEach((line, i) =>
				page.drawText(clean(line), {
					x: margin,
					y: pageSize.height - margin - i * nameLineHeight - doctorNameSize,
					size: doctorNameSize,
					font: bold,
					color: INK
				})
			);
			detailLines.forEach((line, i) =>
				page.drawText(clean(line), {
					x: margin,
					y: detailsTop - i * detailLineHeight - doctorDetailsSize,
					size: doctorDetailsSize,
					font: regular,
					color: INK
				})
			);
			page.drawLine({ start: { x: margin, y: ruleY }, end: { x: pageSize.width - margin, y: ruleY }, thickness: 0.75, color: RULE });
		};
	}

	// The template's patient area: the name, address and CPF; an address that does not fit there
	// whole goes at the top of the medication area instead of being cut
	const patientLayout = patientBox
		? patientAreaLayout(content, patientBox.width, Math.max(1, Math.floor(patientBox.height / lineHeight)), measure)
		: null;

	// Patient and date go at the top of the medication area when they have no area of their own
	const header: Block[] = [];
	if (patientLayout?.addressOverflow && content.patientAddress) {
		header.push({
			lines: wrapText(content.patientAddress, medsBox.width, measure).map((text) => ({ text, bold: false, indent: 0 })),
			gapBefore: false
		});
	}
	if (!patientBox) {
		header.push({
			lines: patientLines(content)
				.flatMap((text) => wrapText(text, medsBox.width, measure))
				.map((text) => ({ text, bold: false, indent: 0 })),
			gapBefore: false
		});
	}
	if (!dateBox) header.push({ lines: [{ text: content.date, bold: false, indent: 0 }], gapBefore: false });
	const headerLines = header.flatMap((b) => b.lines);
	const headerHeight = headerLines.length ? headerLines.length * lineHeight + lineHeight * ITEM_GAP * 2 : 0;

	const blocks = medicationBlocks(content, medsBox.width, measure, size);
	let available = medsBox.height - headerHeight;
	let pages = paginate(blocks, available, lineHeight);
	if (pages.length > 1) {
		// Room for "Página 1 de 2" at the bottom of the area
		available -= lineHeight;
		pages = paginate(blocks, available, lineHeight);
	}

	const drawLine = (page: PDFPage, text: string, x: number, top: number, isBold: boolean) => {
		page.drawText(clean(text), { x, y: top - size, size, font: isBold ? bold : regular, color: INK });
	};
	const drawClipped = (page: PDFPage, box: Box, text: string) => {
		const lines = wrapText(text, box.width, measure);
		const fit = Math.max(1, Math.floor(box.height / lineHeight));
		lines.slice(0, fit).forEach((line, i) => drawLine(page, line, box.x, box.top - i * lineHeight, false));
	};

	const drawPatient = (page: PDFPage, box: Box, lines: string[]) => {
		lines.forEach((line, i) => drawLine(page, line, box.x, box.top - i * lineHeight, false));
	};

	pages.forEach((layout, index) => {
		const page = pdf.addPage([pageSize.width, pageSize.height]);
		background(page);
		if (patientBox && patientLayout) drawPatient(page, patientBox, patientLayout.lines);
		if (dateBox) drawClipped(page, dateBox, content.date);
		headerLines.forEach((line, i) => drawLine(page, line.text, medsBox.x, medsBox.top - i * lineHeight, false));
		const top = medsBox.top - headerHeight;
		for (const { line, y } of layout.lines) drawLine(page, line.text, medsBox.x + line.indent, top - y, line.bold);
		if (pages.length > 1) {
			const label = `Página ${index + 1} de ${pages.length}`;
			const width = measure(label, false);
			drawLine(page, label, medsBox.x + medsBox.width - width, medsBox.top - medsBox.height + lineHeight, false);
		}
	});

	return { bytes: await pdf.save(), pages: pages.length };
}
