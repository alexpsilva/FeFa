// See https://svelte.dev/docs/kit/types#app.d.ts
import type { SessionUser } from '#lib/server/auth/accounts.ts';

declare global {
	namespace App {
		interface Locals {
			/** The signed-in user's id, from a valid access token. Set by hooks.server.ts. */
			userId: string | null;
			/**
			 * The signed-in user, read from the database by hooks.server.ts (active accounts only).
			 * Null on public pages and on medication suggestions outside "Ver como".
			 */
			user: SessionUser | null;
			/**
			 * The doctor whose clinical records this request may read or change: the signed-in doctor,
			 * or the doctor an admin looks at in "Ver como" (read-only). Null for an admin outside
			 * "Ver como", so record queries never run for them.
			 */
			doctorId: string | null;
			/**
			 * Set while an admin uses a doctor's records: read-only "Ver como" for a real doctor,
			 * "Entrar como" with full doctor permissions (canWrite) for a test doctor.
			 */
			viewAs: { doctor: SessionUser; canWrite: boolean } | null;
		}
		interface Error {
			message: string;
		}
	}
}

export {};
