// Formatting and normalisation shared by the server and the browser.

export const TIME_ZONE = 'America/Sao_Paulo';

/** Lowercase, accents removed, spaces collapsed: "  José  da Silva" -> "jose da silva". */
export function normalizeName(name: string): string {
	return name
		.normalize('NFD')
		.replace(/\p{Diacritic}/gu, '')
		.toLowerCase()
		.replace(/\s+/g, ' ')
		.trim();
}

export function digitsOnly(value: string): string {
	return value.replace(/\D/g, '');
}

/** True for an 11-digit CPF whose check digits are correct. */
export function isValidCpf(value: string): boolean {
	const cpf = digitsOnly(value);
	if (cpf.length !== 11 || /^(\d)\1{10}$/.test(cpf)) return false;
	const digits = cpf.split('').map(Number);
	const check = (length: number) => {
		let sum = 0;
		for (let i = 0; i < length; i++) sum += digits[i] * (length + 1 - i);
		const rest = (sum * 10) % 11;
		return rest === 10 ? 0 : rest;
	};
	return check(9) === digits[9] && check(10) === digits[10];
}

export function formatCpf(value: string | null | undefined): string {
	const cpf = digitsOnly(value ?? '');
	if (cpf.length !== 11) return value ?? '';
	return `${cpf.slice(0, 3)}.${cpf.slice(3, 6)}.${cpf.slice(6, 9)}-${cpf.slice(9)}`;
}

/** Brazilian phone formatting for 10 or 11 digits; anything else is shown as typed. */
export function formatPhone(value: string): string {
	const d = digitsOnly(value);
	if (d.length === 11) return `(${d.slice(0, 2)}) ${d.slice(2, 7)}-${d.slice(7)}`;
	if (d.length === 10) return `(${d.slice(0, 2)}) ${d.slice(2, 6)}-${d.slice(6)}`;
	return value;
}

/** Today's calendar date in Brazil as YYYY-MM-DD, whatever the server's time zone. */
export function todayInBrazil(now: Date = new Date()): string {
	return new Intl.DateTimeFormat('en-CA', {
		timeZone: TIME_ZONE,
		year: 'numeric',
		month: '2-digit',
		day: '2-digit'
	}).format(now);
}

const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})$/;

/** True for a real calendar date written as YYYY-MM-DD. */
export function isIsoDate(value: string): boolean {
	const m = ISO_DATE.exec(value);
	if (!m) return false;
	const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
	const date = new Date(Date.UTC(y, mo - 1, d));
	return date.getUTCFullYear() === y && date.getUTCMonth() === mo - 1 && date.getUTCDate() === d;
}

/** "2024-03-07" -> "07/03/2024". Dates are calendar days, so no time zone conversion happens. */
export function formatDate(iso: string | null | undefined): string {
	if (!iso) return '';
	const m = ISO_DATE.exec(iso);
	return m ? `${m[3]}/${m[2]}/${m[1]}` : iso;
}

/** Long form for headings: "7 de março de 2024". */
export function formatDateLong(iso: string): string {
	const m = ISO_DATE.exec(iso);
	if (!m) return iso;
	const date = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
	return new Intl.DateTimeFormat('pt-BR', {
		day: 'numeric',
		month: 'long',
		year: 'numeric',
		timeZone: 'UTC'
	}).format(date);
}

/** A point in time shown in Brazilian time: "07/03/2024 às 14:05". */
export function formatDateTime(value: Date | string): string {
	const date = typeof value === 'string' ? new Date(value) : value;
	const parts = new Intl.DateTimeFormat('pt-BR', {
		timeZone: TIME_ZONE,
		day: '2-digit',
		month: '2-digit',
		year: 'numeric',
		hour: '2-digit',
		minute: '2-digit'
	}).formatToParts(date);
	const get = (type: string) => parts.find((p) => p.type === type)?.value ?? '';
	return `${get('day')}/${get('month')}/${get('year')} às ${get('hour')}:${get('minute')}`;
}

/** A time of day in Brazilian time: "14:05". */
export function formatTime(value: Date): string {
	return new Intl.DateTimeFormat('pt-BR', { timeZone: TIME_ZONE, hour: '2-digit', minute: '2-digit' }).format(value);
}

/** Whole years between a birth date and a reference date (both YYYY-MM-DD). */
export function ageOn(birthDate: string, today: string): number | null {
	const b = ISO_DATE.exec(birthDate);
	const t = ISO_DATE.exec(today);
	if (!b || !t) return null;
	let age = Number(t[1]) - Number(b[1]);
	const beforeBirthday =
		Number(t[2]) < Number(b[2]) || (Number(t[2]) === Number(b[2]) && Number(t[3]) < Number(b[3]));
	if (beforeBirthday) age -= 1;
	return age < 0 ? null : age;
}

export function formatAge(birthDate: string | null | undefined, today = todayInBrazil()): string {
	if (!birthDate) return '';
	const age = ageOn(birthDate, today);
	if (age === null) return '';
	return age === 1 ? '1 ano' : `${age} anos`;
}
