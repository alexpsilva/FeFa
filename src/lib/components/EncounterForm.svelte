<script lang="ts">
	import type { Snippet } from 'svelte';
	import { enhance } from '$app/forms';
	import FieldError from './FieldError.svelte';
	import UnsavedChangesGuard from './UnsavedChangesGuard.svelte';
	import { todayInBrazil } from '#lib/format.ts';

	let {
		values,
		errors = {},
		action = '',
		submitLabel,
		cancelHref,
		hidden,
		before
	}: {
		values: { occurredOn: string; note: string };
		errors?: Record<string, string>;
		action?: string;
		submitLabel: string;
		cancelHref: string;
		hidden?: Snippet;
		before?: Snippet;
	} = $props();

	let dirty = $state(false);
	let saving = $state(false);
	const today = todayInBrazil();
</script>

<UnsavedChangesGuard {dirty} />

<form
	method="POST"
	{action}
	class="space-y-5"
	novalidate
	oninput={() => (dirty = true)}
	use:enhance={() => {
		saving = true;
		const wasDirty = dirty;
		dirty = false;
		return async ({ result, update }) => {
			saving = false;
			if (result.type === 'failure' || result.type === 'error') dirty = wasDirty;
			await update({ reset: false });
		};
	}}
>
	{@render hidden?.()}
	{@render before?.()}

	<div class="max-w-xs">
		<label class="label" for="occurredOn">Data da consulta <span class="text-red-700">*</span></label>
		<input
			class="field"
			id="occurredOn"
			name="occurredOn"
			type="date"
			max={today}
			value={values.occurredOn}
			required
			aria-invalid={!!errors.occurredOn}
			aria-describedby={errors.occurredOn ? 'occurredOn-error' : undefined}
		/>
		<FieldError id="occurredOn-error" message={errors.occurredOn} />
	</div>

	<div>
		<label class="label" for="note">Conteúdo da consulta <span class="text-red-700">*</span></label>
		<textarea
			class="field min-h-[50dvh] leading-relaxed sm:min-h-80"
			id="note"
			name="note"
			required
			aria-invalid={!!errors.note}
			aria-describedby={errors.note ? 'note-error' : undefined}>{values.note}</textarea
		>
		<FieldError id="note-error" message={errors.note} />
	</div>

	<div class="flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">
		<a class="btn-secondary" href={cancelHref}>Cancelar</a>
		<button class="btn-primary" type="submit" disabled={saving}>{saving ? 'Salvando…' : submitLabel}</button>
	</div>
</form>
