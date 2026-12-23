// Fictional people only. Never put real patient information in tests.
export const DOCTOR_A = { name: 'Dra. Ana Teste', email: 'ana.teste@exemplo.com' };
export const DOCTOR_B = { name: 'Dr. Bruno Teste', email: 'bruno.teste@exemplo.com' };
export const ADMIN = { name: 'Admin Teste', email: 'admin.teste@exemplo.com' };

/** Fictional professional data ("Meus dados"), which a doctor needs before using FeFa. */
export const PROFILE = { crmNumber: '123456', crmUf: 'RJ', officeAddress: 'Rua do Consultório Fictício, 10, Rio de Janeiro - RJ', phone: '' };

/** A fictional patient address: without one, FeFa refuses to export a prescription. */
export const PATIENT_ADDRESS = 'Rua Fictícia, 1, Centro, Rio de Janeiro - RJ';

/** Signs the test server's access tokens (see playwright.config.ts). Test builds only. */
export const E2E_ACCESS_TOKEN_SECRET = 'e2e-only-secret-e2e-only-secret-e2e-only';

/** The test server's secret for the daily cleanup endpoint. Test builds only. */
export const E2E_CRON_SECRET = 'e2e-only-cron-secret-e2e-only';

/** A unique fictional name, so tests running in parallel never see each other's patients. */
export function uniqueName(prefix = 'Paciente') {
	return `${prefix} ${Math.random().toString(36).slice(2, 8)} Fictício`;
}

/** A unique fictional email. */
export function uniqueEmail(prefix = 'medica') {
	return `${prefix}.${Math.random().toString(36).slice(2, 8)}@exemplo.com`;
}
