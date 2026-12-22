<script lang="ts">
	import { enhance } from '$app/forms';
	import FieldError from './FieldError.svelte';

	let {
		action,
		values,
		errors,
		submitLabel,
		cancelHref
	}: {
		/** Named form action, such as "?/save". Leave out for the page's default action. */
		action?: string;
		values: { name: string; email: string };
		errors: Record<string, string>;
		submitLabel: string;
		cancelHref: string;
	} = $props();
</script>

<form method="POST" {action} use:enhance class="space-y-4" novalidate>
	<div>
		<label class="label" for="user-name">Nome</label>
		<input
			class="field"
			id="user-name"
			name="name"
			value={values.name}
			autocomplete="off"
			required
			aria-invalid={errors.name ? 'true' : undefined}
			aria-describedby={errors.name ? 'user-name-error' : undefined}
		/>
		<FieldError id="user-name-error" message={errors.name} />
	</div>
	<div>
		<label class="label" for="user-email">E-mail</label>
		<input
			class="field"
			id="user-email"
			name="email"
			type="email"
			inputmode="email"
			autocapitalize="none"
			value={values.email}
			autocomplete="off"
			required
			aria-invalid={errors.email ? 'true' : undefined}
			aria-describedby={errors.email ? 'user-email-error' : 'user-email-hint'}
		/>
		<p id="user-email-hint" class="mt-1 text-sm text-slate-500">A pessoa entra no FeFa com o Google usando este e-mail, ou com este e-mail e uma senha definida pelo link que você gera aqui.</p>
		<FieldError id="user-email-error" message={errors.email} />
	</div>
	<div class="flex flex-col gap-3 sm:flex-row">
		<button class="btn-primary" type="submit">{submitLabel}</button>
		<a class="btn-secondary" href={cancelHref}>Cancelar</a>
	</div>
</form>
