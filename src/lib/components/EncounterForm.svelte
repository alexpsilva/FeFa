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
		before,
		prescription,
		withNote = true,
		dateLabel = 'Data da consulta'
	}: {
		values: { occurredOn: string; note: string };
		errors?: Record<string, string>;
		action?: string;
		submitLabel: string;
		cancelHref: string;
		hidden?: Snippet;
		before?: Snippet;
		/** The prescription section, placed after the note. */
		prescription?: Snippet;
		/** False for a prescription change, which has only a date and the prescription. */
		withNote?: boolean;
		dateLabel?: string;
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
		<label class="label" for="occurredOn">{dateLabel} <span class="text-red-700">*</span></label>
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

	{#if withNote}
	<div>
		<label class="label" for="note">Conteúdo da consulta</label>
		<p id="note-hint" class="mb-1 text-xs text-slate-500">Pode ficar em branco quando a consulta só altera a prescrição.</p>
		<textarea
			class="field min-h-[40dvh] leading-relaxed sm:min-h-80"
			id="note"
			name="note"
			aria-invalid={!!errors.note}
			aria-describedby={errors.note ? 'note-error note-hint' : 'note-hint'}>{values.note}</textarea
		>
		<FieldError id="note-error" message={errors.note} />
	</div>
	{/if}

	{@render prescription?.()}

	<div class="flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">
		<a class="btn-secondary" href={cancelHref}>Cancelar</a>
		<button class="btn-primary" type="submit" disabled={saving}>{saving ? 'Salvando…' : submitLabel}</button>
	</div>
</form>
