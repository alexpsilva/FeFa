// Fictional people only. Never put real patient information in tests.
export const DOCTOR_A = { name: 'Dra. Ana Teste', email: 'ana.teste@exemplo.com' };
export const DOCTOR_B = { name: 'Dr. Bruno Teste', email: 'bruno.teste@exemplo.com' };

/** A unique fictional name, so tests running in parallel never see each other's patients. */
export function uniqueName(prefix = 'Paciente') {
	return `${prefix} ${Math.random().toString(36).slice(2, 8)} Fictício`;
}
