// The doctor's professional data that a printed prescription must carry (Lei 5.991/1973, art. 35:
// the prescriber's registration number and practice address). A doctor fills them in on
// "Meus dados" before using anything else in FeFa (Alex, 2026-12-23).

/** The 27 federative units, for the CRM's state. */
export const UFS = [
	'AC', 'AL', 'AP', 'AM', 'BA', 'CE', 'DF', 'ES', 'GO', 'MA', 'MT', 'MS', 'MG', 'PA', 'PB', 'PR', 'PE', 'PI', 'RJ', 'RN', 'RS',
	'RO', 'RR', 'SC', 'SP', 'SE', 'TO'
] as const;
export type Uf = (typeof UFS)[number];

export const MAX_CRM_DIGITS = 10;
export const MAX_OFFICE_ADDRESS = 500;

export type DoctorProfile = {
	crmNumber: string | null;
	crmUf: string | null;
	officeAddress: string | null;
	/** Digits only; optional. */
	phone: string | null;
};

/** True when everything a prescription needs is filled in (the phone is optional). */
export function isProfileComplete(p: DoctorProfile): boolean {
	return !!(p.crmNumber && p.crmUf && p.officeAddress?.trim());
}

/** "CRM-RJ 123456". */
export function formatCrm(uf: string, number: string): string {
	return `CRM-${uf} ${number}`;
}
