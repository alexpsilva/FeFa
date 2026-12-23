<script lang="ts">
	import type { Snippet } from 'svelte';
	import { enhance } from '$app/forms';
	import FieldError from './FieldError.svelte';
	import UnsavedChangesGuard from './UnsavedChangesGuard.svelte';
	import { formatCpf, formatPhone, todayInBrazil } from '#lib/format.ts';

	type Values = {
		name: string;
		birthDate: string;
		cpf: string;
		phones: string[];
		address: string;
		note: string;
	};

	let {
		values,
		errors = {},
		action = '',
		submitLabel,
		cancelHref,
		hidden,
		before
	}: {
		values: Values;
		errors?: Record<string, string>;
		action?: string;
		submitLabel: string;
		cancelHref: string;
		hidden?: Snippet;
		before?: Snippet;
	} = $props();

	// The form keeps its own copy so typed text survives failed saves and re-renders
	// svelte-ignore state_referenced_locally
	let phones = $state(values.phones.length ? [...values.phones] : ['']);
	let dirty = $state(false);
	let saving = $state(false);
	const today = todayInBrazil();

	function addPhone() {
		phones.push('');
		dirty = true;
	}

	function removePhone(index: number) {
		phones.splice(index, 1);
		if (phones.length === 0) phones.push('');
		dirty = true;
	}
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

	{#if Object.keys(errors).length}
		<p role="alert" class="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-800">
			Não foi possível salvar. Corrija os campos destacados.
		</p>
	{/if}

	<div>
		<label class="label" for="name">Nome <span class="text-red-700">*</span></label>
		<input
			class="field"
			id="name"
			name="name"
			value={values.name}
			required
			maxlength="200"
			autocomplete="off"
			aria-invalid={!!errors.name}
			aria-describedby={errors.name ? 'name-error' : undefined}
		/>
		<FieldError id="name-error" message={errors.name} />
	</div>

	<div class="grid gap-5 sm:grid-cols-2">
		<div>
			<label class="label" for="birthDate">Data de nascimento</label>
			<input
				class="field"
				id="birthDate"
				name="birthDate"
				type="date"
				min="1900-01-01"
				max={today}
				value={values.birthDate}
				aria-invalid={!!errors.birthDate}
				aria-describedby={errors.birthDate ? 'birthDate-error' : undefined}
			/>
			<FieldError id="birthDate-error" message={errors.birthDate} />
		</div>
		<div>
			<label class="label" for="cpf">CPF</label>
			<input
				class="field"
				id="cpf"
				name="cpf"
				inputmode="numeric"
				placeholder="000.000.000-00"
				value={formatCpf(values.cpf)}
				onblur={(e) => (e.currentTarget.value = formatCpf(e.currentTarget.value))}
				aria-invalid={!!errors.cpf}
				aria-describedby={errors.cpf ? 'cpf-error' : undefined}
			/>
			<FieldError id="cpf-error" message={errors.cpf} />
		</div>
	</div>

	<fieldset>
		<legend class="label">Telefones</legend>
		<div class="space-y-2">
			{#each phones as _, i (i)}
				<div class="flex gap-2">
					<label class="sr-only" for={`phone-${i}`}>Telefone {i + 1}</label>
					<input
						class="field"
						id={`phone-${i}`}
						name="phones"
						type="tel"
						inputmode="tel"
						autocomplete="off"
						placeholder="(21) 98765-4321"
						bind:value={phones[i]}
						onblur={() => (phones[i] = formatPhone(phones[i]))}
						aria-invalid={!!errors.phones}
					/>
					{#if phones.length > 1 || phones[i]}
						<button type="button" class="btn-secondary shrink-0 px-3" aria-label={`Remover telefone ${i + 1}`} onclick={() => removePhone(i)}>
							Remover
						</button>
					{/if}
				</div>
			{/each}
		</div>
		<FieldError id="phones-error" message={errors.phones} />
		<button type="button" class="mt-2 text-sm font-semibold text-brand-700 hover:underline" onclick={addPhone}>
			+ Adicionar telefone
		</button>
	</fieldset>

	<div>
		<label class="label" for="address">Endereço</label>
		<input
			class="field"
			id="address"
			name="address"
			value={values.address}
			maxlength="500"
			autocomplete="off"
			aria-describedby={errors.address ? 'address-error' : 'address-hint'}
		/>
		<p id="address-hint" class="mt-1 text-sm text-slate-500" data-testid="address-hint">
			Opcional, mas sem o endereço não dá para gerar a receita: a lei pede o endereço do paciente nela.
		</p>
		<FieldError id="address-error" message={errors.address} />
	</div>

	<div>
		<label class="label" for="note">Observações</label>
		<textarea class="field min-h-28" id="note" name="note" rows="4">{values.note}</textarea>
		<FieldError id="note-error" message={errors.note} />
	</div>

	<div class="flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">
		<a class="btn-secondary" href={cancelHref}>Cancelar</a>
		<button class="btn-primary" type="submit" disabled={saving}>{saving ? 'Salvando…' : submitLabel}</button>
	</div>
</form>
