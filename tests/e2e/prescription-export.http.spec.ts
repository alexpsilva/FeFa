// Prescription templates and exported PDFs through plain HTTP, as a browser would send them.
import { whitePng } from '../support/png';
import { ADMIN, DOCTOR_A, DOCTOR_B, PATIENT_ADDRESS, uniqueName } from './fixtures';
import { expect, test, userId } from './session';

const AREAS = JSON.stringify({
	medications: { x: 0.1, y: 0.25, w: 0.8, h: 0.55 },
	patient: { x: 0.1, y: 0.15, w: 0.8, h: 0.05 },
	date: null
});

test('a doctor saves a template, exports a prescription and gets the same file back while nothing changed', async ({ signIn }) => {
	const doctor = await signIn(DOCTOR_A.email);

	// A file that is not an image is refused, whatever its name says
	let response = await doctor.post('/modelo-receita', {
		multipart: { image: { name: 'modelo.png', mimeType: 'image/png', buffer: Buffer.from('%PDF-1.7') }, paper: 'A5', fontSize: '12', areas: AREAS }
	});
	expect(response.status()).toBe(400);
	expect(await response.text()).toContain('Envie uma imagem PNG ou JPG.');

	response = await doctor.post('/modelo-receita', {
		multipart: { image: { name: 'modelo.png', mimeType: 'image/png', buffer: Buffer.from(whitePng(420, 595)) }, paper: 'A5', fontSize: '12', areas: AREAS }
	});
	expect(response.ok()).toBe(true);
	let html = await response.text();
	expect(html).toContain('Modelo de receita salvo.');
	const imageUrl = html.match(/src="(\/modelo-receita\/imagem\/[0-9a-f-]{36})"/)![1];
	expect((await doctor.get(imageUrl)).headers()['content-type']).toBe('image/png');
	const sample = await doctor.get('/modelo-receita/exemplo');
	expect(sample.headers()['content-type']).toBe('application/pdf');
	expect(sample.headers()['x-frame-options']).toBe('SAMEORIGIN');

	// A patient with one medication of this doctor and one from another doctor
	const name = uniqueName('Receita');
	const patientUrl = new URL((await doctor.post('/pacientes/novo', { form: { name, phones: '' } })).url()).pathname;
	html = await (
		await doctor.post(`${patientUrl}/consultas/nova`, {
			form: {
				occurredOn: '2026-12-01',
				note: '',
				'added.0.id': '',
				'added.0.name': 'Remédio Fictício 10 mg',
				'added.0.dosage': '1 comprimido ao dia',
				'added.1.id': '',
				'added.1.name': 'Outro Remédio Fictício',
				'added.1.dosage': '1 cápsula à noite',
				'added.1.fromOther': 'on',
				'added.1.otherDoctorName': 'Dra. Outra'
			}
		})
	).text();
	expect(html).toContain('cadastre o endereço do paciente');

	// Without the patient's address the server refuses, whatever the page shows
	response = await doctor.post(`${patientUrl}?/exportar`, { form: { modo: 'baixar' }, maxRedirects: 0 });
	expect(response.status()).toBe(400);
	expect(await response.text()).toContain('Para gerar a receita, cadastre o endereço do paciente.');
	await doctor.post(`${patientUrl}/editar?/save`, { form: { name, phones: '', address: PATIENT_ADDRESS } });
	expect(await (await doctor.get(patientUrl)).text()).toContain('Incluir medicamentos de outros médicos');

	// "Baixar PDF" of the current prescription: the PDF is made, saved and downloaded
	response = await doctor.post(`${patientUrl}?/exportar`, { form: { modo: 'baixar' }, maxRedirects: 0 });
	expect(response.status()).toBe(303);
	const download = response.headers()['location'];
	expect(download).toMatch(new RegExp(`^${patientUrl}/receitas/[0-9a-f-]{36}\\?baixar=1$`));
	response = await doctor.get(download);
	expect(response.headers()['content-type']).toBe('application/pdf');
	expect(response.headers()['content-disposition']).toMatch(/^attachment; filename="receita-receita-[a-z0-9-]+\.pdf"$/);
	expect(response.headers()['cache-control']).toBe('no-store');
	const first = await response.body();
	expect(first.subarray(0, 5).toString()).toBe('%PDF-');

	// "Imprimir" right after: the same saved file, shown in the browser
	response = await doctor.post(`${patientUrl}?/exportar`, { form: { modo: 'imprimir' }, maxRedirects: 0 });
	const printUrl = response.headers()['location'];
	expect(printUrl).toBe(download.replace('?baixar=1', ''));
	response = await doctor.get(printUrl);
	expect(response.headers()['content-disposition']).toMatch(/^inline;/);
	expect(response.headers()['x-frame-options']).toBe('SAMEORIGIN');
	expect(Buffer.compare(await response.body(), first)).toBe(0);

	// Including the other doctor's medication is another prescription, so another file
	response = await doctor.post(`${patientUrl}?/exportar`, { form: { modo: 'baixar', incluirOutros: '1' }, maxRedirects: 0 });
	expect(response.headers()['location']).not.toBe(download);

	html = await (await doctor.get(patientUrl)).text();
	expect(html).toContain('Receitas emitidas');
	expect(html).toContain('com outros médicos');
});

test('another doctor never reaches the template, the PDFs or the export of someone else’s patient', async ({ signIn }) => {
	const doctorA = await signIn(DOCTOR_A.email);
	const doctorB = await signIn(DOCTOR_B.email);
	await doctorA.post('/modelo-receita', {
		multipart: { image: { name: 'modelo.png', mimeType: 'image/png', buffer: Buffer.from(whitePng(420, 595)) }, paper: 'A5', fontSize: '12', areas: AREAS }
	});
	const patientUrl = new URL((await doctorA.post('/pacientes/novo', { form: { name: uniqueName('Isolado'), phones: '', address: PATIENT_ADDRESS } })).url()).pathname;
	await doctorA.post(`${patientUrl}/consultas/nova`, {
		form: { occurredOn: '2026-12-02', note: '', 'added.0.id': '', 'added.0.name': 'Remédio Isolado', 'added.0.dosage': 'x' }
	});
	const location = (await doctorA.post(`${patientUrl}?/exportar`, { form: { modo: 'baixar' }, maxRedirects: 0 })).headers()['location'];
	const html = await (await doctorA.get('/modelo-receita')).text();
	const imageUrl = html.match(/src="(\/modelo-receita\/imagem\/[0-9a-f-]{36})"/)![1];

	expect((await doctorB.get(location)).status()).toBe(404);
	expect((await doctorB.get(imageUrl)).status()).toBe(404);
	expect((await doctorB.post(`${patientUrl}?/exportar`, { form: { modo: 'baixar' }, maxRedirects: 0 })).status()).toBe(404);
});

test('"Ver como": the admin can open the doctor’s issued PDFs but cannot export a new one', async ({ signIn }) => {
	const doctor = await signIn(DOCTOR_A.email);
	await doctor.post('/modelo-receita', {
		multipart: { image: { name: 'modelo.png', mimeType: 'image/png', buffer: Buffer.from(whitePng(420, 595)) }, paper: 'A4', fontSize: '12', areas: AREAS }
	});
	const patientUrl = new URL((await doctor.post('/pacientes/novo', { form: { name: uniqueName('Admin'), phones: '', address: PATIENT_ADDRESS } })).url()).pathname;
	await doctor.post(`${patientUrl}/consultas/nova`, {
		form: { occurredOn: '2026-12-03', note: '', 'added.0.id': '', 'added.0.name': 'Remédio Visto', 'added.0.dosage': 'x' }
	});
	const location = (await doctor.post(`${patientUrl}?/exportar`, { form: { modo: 'imprimir' }, maxRedirects: 0 })).headers()['location'];

	const admin = await signIn(ADMIN.email);
	await admin.post(`/usuarios/${await userId(DOCTOR_A.email)}?/viewAs`, { form: {} });
	expect((await admin.get(location)).headers()['content-type']).toBe('application/pdf');
	const html = await (await admin.get(patientUrl)).text();
	expect(html).toContain('Receitas emitidas');
	expect(html).not.toContain('Baixar PDF');
	expect((await admin.post(`${patientUrl}?/exportar`, { form: { modo: 'baixar' }, maxRedirects: 0 })).status()).toBe(303);
	expect(
		(
			await admin.post('/modelo-receita', {
				multipart: { image: { name: 'x.png', mimeType: 'image/png', buffer: Buffer.from(whitePng(420, 595)) }, paper: 'A5', fontSize: '12', areas: AREAS },
				maxRedirects: 0
			})
		).status()
	).toBe(303);
});
