// See https://svelte.dev/docs/kit/types#app.d.ts
declare global {
	namespace App {
		interface Locals {
			/** The signed-in doctor's id, set by hooks.server.ts from a valid access token. */
			doctorId: string | null;
		}
		interface Error {
			message: string;
		}
	}
}

export {};
