import { PDFDocument } from 'pdf-lib';
import { describe, expect, it } from 'vitest';
import { whitePng } from '../../../tests/support/png';
import {
	areaBox,
	medicationBlocks,
	paginate,
	patientAreaLayout,
	patientAreaLines,
	patientLines,
	renderPrescriptionPdf,
	wrapText,
	type PrescriptionContent,
	type TemplateForPdf
} from './prescriptionPdf';

// Every character is 1 point wide: easy widths to reason about
const measure = (text: string) => text.length;

const item = (medicationName: string, dosage: string | null = null) => ({
	medicationName,
	dosage,
	endsOn: null,
	fromOtherDoctor: false,
	otherDoctorName: null
});

describe('wrapText', () => {
	it('breaks at spaces within the width', () => {
		expect(wrapText('um dois tres quatro', 8, measure)).toEqual(['um dois', 'tres', 'quatro']);
	});

	it('cuts a word longer than the line', () => {
		expect(wrapText('abcdefghij', 4, measure)).toEqual(['abcd', 'efgh', 'ij']);
	});

	it('returns nothing for blank text', () => {
		expect(wrapText('   ', 10, measure)).toEqual([]);
	});
});

describe('medicationBlocks', () => {
	it('numbers medications, puts posology under them and ends other doctors’ medications with who prescribed them', () => {
		const content: PrescriptionContent = {
			patientName: 'Paciente',
			date: '22/12/2026',
			items: [{ ...item('Losartana 50 mg', '1 cp de manhã\n1 cp à noite'), endsOn: '2026-12-31' }],
			otherDoctorItems: [{ ...item('Levotiroxina 50 mcg'), fromOtherDoctor: true, otherDoctorName: 'Dr. Fulano' }]
		};
		const blocks = medicationBlocks(content, 200, measure, 10);
		expect(blocks.map((b) => b.lines.map((l) => l.text))).toEqual([
			['1. Losartana 50 mg', '1 cp de manhã', '1 cp à noite', 'Tomar até 31/12/2026'],
			['2. Levotiroxina 50 mcg', 'Conforme prescrito por Dr. Fulano']
		]);
		expect(blocks[0].lines[1].indent).toBe(15);
		expect(blocks[1].lines[0].bold).toBe(true);
		expect(blocks[1].lines[1].indent).toBe(15);
	});

	it('says "outro médico" when the other doctor’s name was not registered', () => {
		const content: PrescriptionContent = {
			patientName: 'Paciente',
			date: '22/12/2026',
			items: [],
			otherDoctorItems: [{ ...item('Levotiroxina 50 mcg', '1 cp em jejum'), fromOtherDoctor: true }]
		};
		expect(medicationBlocks(content, 200, measure, 10).map((b) => b.lines.map((l) => l.text))).toEqual([
			['1. Levotiroxina 50 mcg', '1 cp em jejum', 'Conforme prescrito por outro médico']
		]);
	});
});

describe('patient lines', () => {
	const base = { date: '22/12/2026', items: [], otherDoctorItems: [] };

	it('prints the name with no label, and the CPF when registered', () => {
		expect(patientLines({ ...base, patientName: 'Maria Fictícia' })).toEqual(['Maria Fictícia']);
		expect(patientLines({ ...base, patientName: 'Maria Fictícia', patientCpf: null })).toEqual(['Maria Fictícia']);
		expect(patientLines({ ...base, patientName: 'Maria Fictícia', patientCpf: '123.456.789-09' })).toEqual([
			'Maria Fictícia',
			'CPF 123.456.789-09'
		]);
	});

	it('puts the CPF under the name in the template area, or beside it when only one line fits', () => {
		const content = { ...base, patientName: 'Maria Fictícia', patientCpf: '123.456.789-09' };
		expect(patientAreaLines(content, 100, 2, measure)).toEqual(['Maria Fictícia', 'CPF 123.456.789-09']);
		expect(patientAreaLines(content, 100, 1, measure)).toEqual(['Maria Fictícia · CPF 123.456.789-09']);
		expect(patientAreaLines({ ...base, patientName: 'Maria Fictícia' }, 100, 1, measure)).toEqual(['Maria Fictícia']);
	});

	const withAddress = { ...base, patientName: 'Maria Fictícia', patientAddress: 'Rua Fictícia, 1', patientCpf: '123.456.789-09' };

	it('prints the address between the name and the CPF', () => {
		expect(patientLines(withAddress)).toEqual(['Maria Fictícia', 'Rua Fictícia, 1', 'CPF 123.456.789-09']);
		expect(patientLines({ ...withAddress, patientCpf: null })).toEqual(['Maria Fictícia', 'Rua Fictícia, 1']);
	});

	it('fits the address in the template’s patient area, folding the CPF beside the name if needed', () => {
		expect(patientAreaLayout(withAddress, 100, 3, measure)).toEqual({
			lines: ['Maria Fictícia', 'Rua Fictícia, 1', 'CPF 123.456.789-09'],
			addressOverflow: false
		});
		expect(patientAreaLayout(withAddress, 100, 2, measure)).toEqual({
			lines: ['Maria Fictícia · CPF 123.456.789-09', 'Rua Fictícia, 1'],
			addressOverflow: false
		});
		expect(patientAreaLayout({ ...withAddress, patientCpf: null }, 100, 2, measure)).toEqual({
			lines: ['Maria Fictícia', 'Rua Fictícia, 1'],
			addressOverflow: false
		});
	});

	it('never cuts the address: when it does not fit whole, it goes to the medication area', () => {
		expect(patientAreaLayout(withAddress, 100, 1, measure)).toEqual({ lines: ['Maria Fictícia · CPF 123.456.789-09'], addressOverflow: true });
		// An address of two lines and a name do not fit in two lines
		const long = { ...withAddress, patientCpf: null, patientAddress: 'Rua Fictícia de Nome Comprido, 1000, apartamento 1201' };
		expect(patientAreaLayout(long, 30, 2, measure)).toEqual({ lines: ['Maria Fictícia'], addressOverflow: true });
		expect(patientAreaLayout(long, 30, 3, measure).addressOverflow).toBe(false);
	});
});

describe('paginate', () => {
	const block = (n: number) => ({ lines: Array.from({ length: n }, (_, i) => ({ text: `l${i}`, bold: false, indent: 0 })), gapBefore: true });

	it('keeps a medication on one page and moves it whole when it does not fit', () => {
		const pages = paginate([block(3), block(3)], 50, 10);
		expect(pages).toHaveLength(2);
		expect(pages[0].lines).toHaveLength(3);
		expect(pages[1].lines.map((l) => l.y)).toEqual([0, 10, 20]);
	});

	it('splits a medication taller than a page', () => {
		const pages = paginate([block(7)], 50, 10);
		expect(pages.map((p) => p.lines.length)).toEqual([5, 2]);
	});

	it('adds space between medications, not before the first on a page', () => {
		const pages = paginate([block(1), block(1)], 100, 10);
		expect(pages[0].lines.map((l) => l.y)).toEqual([0, 14]);
	});
});

const template = (overrides: Partial<TemplateForPdf> = {}): TemplateForPdf => ({
	image: whitePng(420, 595),
	imageType: 'image/png',
	imageWidth: 420,
	imageHeight: 595,
	paper: 'A5',
	fontSize: 12,
	areas: { medications: { x: 0.1, y: 0.25, w: 0.8, h: 0.5 }, patient: { x: 0.1, y: 0.15, w: 0.8, h: 0.05 }, date: null },
	...overrides
});

describe('areaBox', () => {
	it('places an area on the page, following the image centered inside it', () => {
		// A square image on A5 paper is fitted to the page width and centered vertically
		const box = areaBox({ x: 0, y: 0, w: 1, h: 1 }, { imageWidth: 100, imageHeight: 100, paper: 'A5' });
		expect(box.width).toBeCloseTo(419.53);
		expect(box.x).toBeCloseTo(0);
		expect(box.top).toBeCloseTo(595.28 - (595.28 - 419.53) / 2);
	});
});

describe('renderPrescriptionPdf', () => {
	it('makes a one-page PDF for a short list', async () => {
		const content: PrescriptionContent = { patientName: 'Paciente Fictício', date: '22/12/2026', items: [item('Dipirona 500 mg', '1 cp se dor')], otherDoctorItems: [] };
		const pdf = await renderPrescriptionPdf(template(), content, { title: 'Receita' });
		expect(pdf.pages).toBe(1);
		const doc = await PDFDocument.load(pdf.bytes);
		expect(doc.getPageCount()).toBe(1);
		expect(doc.getPage(0).getWidth()).toBeCloseTo(419.53);
	});

	it('continues a long list on more pages, at the size the doctor chose', async () => {
		const items = Array.from({ length: 30 }, (_, i) => item(`Medicamento ${i + 1}`, 'Tomar 1 comprimido ao dia'));
		const pdf = await renderPrescriptionPdf(template({ fontSize: 14 }), { patientName: 'Paciente', date: '22/12/2026', items, otherDoctorItems: [] }, { title: 'Receita' });
		expect(pdf.pages).toBeGreaterThan(1);
	});

	it('without a template, uses a blank A4 page headed by the doctor’s name', async () => {
		const content: PrescriptionContent = {
			doctorName: 'Dra. Fictícia de Souza',
			patientName: 'Paciente Fictício',
			date: '22/12/2026',
			items: [item('Dipirona 500 mg', '1 cp se dor')],
			otherDoctorItems: []
		};
		const pdf = await renderPrescriptionPdf(null, content, { title: 'Receita' });
		expect(pdf.pages).toBe(1);
		const doc = await PDFDocument.load(pdf.bytes);
		expect(doc.getPage(0).getWidth()).toBeCloseTo(595.28);
		expect(doc.getPage(0).getHeight()).toBeCloseTo(841.89);
		// No image on the page: only text and a line
		expect(pdf.bytes.byteLength).toBeLessThan(10_000);
	});

	it('without a template, prints the doctor’s CRM, office and phone, and the patient’s address', async () => {
		const content: PrescriptionContent = {
			doctorName: 'Dra. Fictícia de Souza',
			doctorDetails: ['CRM-RJ 123456', 'Rua do Consultório Fictício, 10, sala 201, Botafogo, Rio de Janeiro - RJ', 'Tel. (21) 3456-7890'],
			patientName: 'Paciente Fictício',
			patientAddress: 'Rua Fictícia, 1, Centro, Rio de Janeiro - RJ',
			patientCpf: '123.456.789-09',
			date: '22/12/2026',
			items: [item('Dipirona 500 mg', '1 cp se dor')],
			otherDoctorItems: []
		};
		await expect(renderPrescriptionPdf(null, content, { title: 'Receita' })).resolves.toMatchObject({ pages: 1 });
	});

	it('with a small patient area, moves a long address to the medication area instead of cutting it', async () => {
		const content: PrescriptionContent = {
			patientName: 'Paciente Fictício',
			patientAddress: 'Rua Fictícia de Nome Bem Comprido, 1000, apartamento 1201, bloco B, Centro, Rio de Janeiro - RJ',
			date: '22/12/2026',
			items: [item('Dipirona 500 mg', '1 cp se dor')],
			otherDoctorItems: []
		};
		await expect(renderPrescriptionPdf(template(), content, { title: 'Receita' })).resolves.toMatchObject({ pages: 1 });
	});

	it('without a template, continues a long list on more pages', async () => {
		const items = Array.from({ length: 60 }, (_, i) => item(`Medicamento ${i + 1}`, 'Tomar 1 comprimido ao dia'));
		const pdf = await renderPrescriptionPdf(null, { doctorName: 'Dr. 😀 Teste', patientName: 'Paciente', date: '22/12/2026', items, otherDoctorItems: [] }, { title: 'Receita' });
		expect(pdf.pages).toBeGreaterThan(1);
		const doc = await PDFDocument.load(pdf.bytes);
		expect(doc.getPageCount()).toBe(pdf.pages);
	});

	it('draws characters the font lacks as "?" instead of failing', async () => {
		const content: PrescriptionContent = { patientName: 'Paciente 😀', date: '22/12/2026', items: [item('Remédio ✓', 'meia → inteira')], otherDoctorItems: [] };
		await expect(renderPrescriptionPdf(template(), content, { title: 'Receita' })).resolves.toMatchObject({ pages: 1 });
	});
});
