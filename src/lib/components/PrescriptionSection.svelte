<script lang="ts">
	import { onMount } from 'svelte';
	import FieldError from './FieldError.svelte';
	import MedicationInput from './MedicationInput.svelte';
	import { formatDate } from '#lib/format.ts';
	import type { AddedRowValues, PrescriptionFormValues } from '#lib/server/forms.ts';

	type CurrentInfo = {
		id: string;
		medicationName: string;
		dosage: string | null;
		endsOn: string | null;
		fromOtherDoctor: boolean;
		otherDoctorName: string | null;
	};

	let {
		items,
		values,
		errors = {},
		prescriptionError,
		standalone = false
	}: {
		/** Medications the patient arrived with. */
		items: CurrentInfo[];
		values: PrescriptionFormValues;
		errors?: Record<string, string>;
		prescriptionError?: string;
		/** True on the "Alterar prescrição" screen, where there is no consultation. */
		standalone?: boolean;
	} = $props();

	const blankRow = (): AddedRowValues => ({
		id: '',
		name: '',
		medicationId: '',
		dosage: '',
		endsOn: '',
		fromOther: false,
		otherDoctorName: '',
		remove: false
	});

	// Without JavaScript one empty row is always offered; with it, rows are added on demand.
	// Key 0 belongs to that empty row, so the rows the form arrived with start at 1: two rows with
	// the same key break the page as soon as it opens (a consultation that started a medication).
	let mounted = $state(false);
	// svelte-ignore state_referenced_locally
	let added: (AddedRowValues & { key: number })[] = $state(values.added.map((row, i) => ({ ...row, key: i + 1 })));
	// svelte-ignore state_referenced_locally
	let nextKey = values.added.length + 1;
	onMount(() => (mounted = true));

	const actionOf = (id: string) => values.current[id]?.action ?? 'keep';
	const labels = { keep: 'Manter', change: 'Alterar dose', stop: 'Suspender' } as const;

	function addRow() {
		added.push({ ...blankRow(), key: nextKey++ });
	}
</script>

<section id="prescricao" class="space-y-4 scroll-mt-4" aria-labelledby="prescription-title">
	<div>
		<h2 id="prescription-title" class="text-lg font-semibold">Prescrição</h2>
		<p class="text-sm text-slate-600">O que muda nos remédios do paciente a partir {standalone ? 'desta data' : 'desta consulta'}.</p>
	</div>

	{#if prescriptionError}
		<p role="alert" class="rounded-lg border border-red-300 bg-red-50 p-3 text-sm text-red-800">{prescriptionError}</p>
	{/if}

	{#if items.length === 0}
		<p class="rounded-lg bg-slate-50 p-3 text-sm text-slate-600">O paciente não tinha remédios em uso.</p>
	{:else}
		<ul class="divide-y divide-slate-200 rounded-lg border border-slate-200" data-testid="current-prescription-form">
			{#each items as item (item.id)}
				{@const key = `current.${item.id}`}
				{@const v = values.current[item.id]}
				<li class="group space-y-3 p-3">
					<div>
						<p class="font-medium break-words">
							{item.medicationName}
							{#if item.fromOtherDoctor}
								<span class="ml-1 rounded bg-slate-100 px-1.5 py-0.5 text-xs font-normal text-slate-700">outro médico</span>
							{/if}
						</p>
						{#if item.dosage}<p class="text-sm break-words text-slate-600">{item.dosage}</p>{/if}
						{#if item.endsOn}<p class="text-xs text-slate-500">Até {formatDate(item.endsOn)}</p>{/if}
					</div>
					<fieldset>
						<legend class="sr-only">O que fazer com {item.medicationName}</legend>
						<div class="flex flex-wrap gap-2">
							{#each ['keep', 'change', 'stop'] as const as action (action)}
								<label
									class={[
										'inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-lg border px-3 text-sm',
										'has-[:checked]:border-brand-700 has-[:checked]:bg-brand-50 has-[:checked]:font-semibold',
										action === 'stop' ? 'border-slate-300 has-[:checked]:border-red-700 has-[:checked]:bg-red-50' : 'border-slate-300'
									]}
								>
									<input
										type="radio"
										name={`${key}.action`}
										value={action}
										checked={actionOf(item.id) === action}
										class="accent-brand-700"
									/>
									{labels[action]}
								</label>
							{/each}
						</div>
					</fieldset>
					<div class="hidden space-y-3 rounded-lg bg-slate-50 p-3 group-has-[input[value=change]:checked]:block">
						<div>
							<label class="label" for={`${key}.name`}>Medicamento com a nova dose</label>
							<MedicationInput
								id={`${key}.name`}
								name={`${key}.name`}
								value={v?.name || item.medicationName}
								medicationId={v?.medicationId ?? ''}
								invalid={!!errors[`${key}.name`]}
								describedBy={errors[`${key}.name`] ? `${key}.name-error` : undefined}
							/>
							<FieldError id={`${key}.name-error`} message={errors[`${key}.name`]} />
						</div>
						<div>
							<label class="label" for={`${key}.dosage`}>Posologia</label>
							<input class="field" id={`${key}.dosage`} name={`${key}.dosage`} value={v?.dosage ?? item.dosage ?? ''} />
							<FieldError id={`${key}.dosage-error`} message={errors[`${key}.dosage`]} />
						</div>
						<div class="max-w-xs">
							<label class="label" for={`${key}.endsOn`}>Tomar até (opcional)</label>
							<input class="field" type="date" id={`${key}.endsOn`} name={`${key}.endsOn`} value={v?.endsOn ?? ''} />
							<FieldError id={`${key}.endsOn-error`} message={errors[`${key}.endsOn`]} />
						</div>
					</div>
				</li>
			{/each}
		</ul>
	{/if}

	<div class="space-y-3" data-testid="added-medications">
		{#each mounted ? added : [...added, { ...blankRow(), key: 0 }] as row, n (row.key)}
			{@const key = `added.${n}`}
			<div class="group space-y-3 rounded-lg border border-slate-200 p-3">
				<input type="hidden" name={`${key}.id`} value={row.id} />
				<div class="flex items-start justify-between gap-3">
					<p class="text-sm font-semibold text-slate-700">{row.id ? 'Iniciado nesta consulta' : 'Novo medicamento'}</p>
					{#if row.id}
						<label class="inline-flex items-center gap-2 text-sm text-red-700">
							<input type="checkbox" name={`${key}.remove`} checked={row.remove} class="accent-red-700" />
							Remover
						</label>
					{:else if mounted}
						<button
							type="button"
							class="text-sm font-semibold text-red-700 hover:underline"
							onclick={() => added.splice(n, 1)}>Remover</button
						>
					{/if}
				</div>
				<div>
					<label class="label" for={`${key}.name`}>Medicamento</label>
					<MedicationInput
						id={`${key}.name`}
						name={`${key}.name`}
						value={row.name}
						medicationId={row.medicationId}
						invalid={!!errors[`${key}.name`]}
						describedBy={errors[`${key}.name`] ? `${key}.name-error` : undefined}
					/>
					<FieldError id={`${key}.name-error`} message={errors[`${key}.name`]} />
				</div>
				<div>
					<label class="label" for={`${key}.dosage`}>Posologia</label>
					<input
						class="field"
						id={`${key}.dosage`}
						name={`${key}.dosage`}
						value={row.dosage}
						placeholder="Ex.: 1 comprimido pela manhã"
					/>
					<FieldError id={`${key}.dosage-error`} message={errors[`${key}.dosage`]} />
				</div>
				<div class="max-w-xs">
					<label class="label" for={`${key}.endsOn`}>Tomar até (opcional)</label>
					<input class="field" type="date" id={`${key}.endsOn`} name={`${key}.endsOn`} value={row.endsOn} />
					<FieldError id={`${key}.endsOn-error`} message={errors[`${key}.endsOn`]} />
				</div>
				<label class="flex items-center gap-2 text-sm">
					<input type="checkbox" name={`${key}.fromOther`} checked={row.fromOther} class="accent-brand-700" />
					Receitado por outro médico (o paciente já tomava)
				</label>
				<div class="hidden group-has-[input[name$='.fromOther']:checked]:block">
					<label class="label" for={`${key}.otherDoctorName`}>Nome do outro médico (opcional)</label>
					<input class="field" id={`${key}.otherDoctorName`} name={`${key}.otherDoctorName`} value={row.otherDoctorName} />
					<FieldError id={`${key}.otherDoctorName-error`} message={errors[`${key}.otherDoctorName`]} />
				</div>
			</div>
		{/each}
		{#if mounted}
			<button type="button" class="btn-secondary w-full sm:w-auto" onclick={addRow}>+ Adicionar medicamento</button>
		{/if}
	</div>
</section>
