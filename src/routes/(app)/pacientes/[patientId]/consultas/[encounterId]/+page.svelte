<script lang="ts">
	import ConfirmDelete from '#lib/components/ConfirmDelete.svelte';
	import EncounterForm from '#lib/components/EncounterForm.svelte';
	import PrescriptionSection from '#lib/components/PrescriptionSection.svelte';
	import { formatDate, formatDateTime } from '#lib/format.ts';

	let { data, form } = $props();
	const href = $derived(`/pacientes/${data.patient.id}`);
	const actionLabel: Record<string, string> = {
		create: 'Registrada',
		import: 'Importada do sistema anterior',
		update: 'Alterada',
		delete: 'Excluída',
		restore: 'Recuperada'
	};
	const d = $derived(data.deletion);
	const hasPrescriptionChanges = $derived(d.started.length + d.changed.length + d.stopped.length > 0);
	const isChange = $derived(data.encounter.kind === 'prescription_change');
	const noun = $derived(isChange ? 'alteração de prescrição' : 'consulta');
</script>

<svelte:head><title>{isChange ? 'Alteração de prescrição' : 'Consulta'} de {formatDate(data.encounter.occurredOn)} · {data.patient.name} · FeFa</title></svelte:head>

<div class="space-y-4">
	<a {href} class="text-sm font-medium text-brand-700 hover:underline">← {data.patient.name}</a>
	<h1 class="text-2xl font-semibold">Editar {noun}</h1>

	<div class="card p-4 sm:p-6">
		{#key form}
			<EncounterForm
				action="?/save"
				values={form?.values ?? data.encounter}
				errors={form && 'errors' in form && form.errors ? form.errors : {}}
				submitLabel="Salvar alterações"
				cancelHref={href}
				withNote={!isChange}
				dateLabel={isChange ? 'Data da alteração' : 'Data da consulta'}
			>
				{#snippet hidden()}
					<input type="hidden" name="updatedAt" value={form && 'updatedAt' in form ? form.updatedAt : data.encounter.updatedAt} />
				{/snippet}
				{#snippet prescription()}
					<PrescriptionSection
						standalone={isChange}
						items={data.prescription.items}
						values={form && 'prescription' in form && form.prescription ? form.prescription : data.prescription.values}
						errors={form && 'errors' in form && form.errors ? form.errors : {}}
						prescriptionError={form && 'prescriptionError' in form ? form.prescriptionError : undefined}
					/>
				{/snippet}
				{#snippet before()}
					{#if form && 'conflict' in form}
						<p role="alert" class="rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">
							Esta {noun} foi alterada em outra janela depois que você abriu esta página. O seu texto continua
							abaixo, mas ainda não foi salvo. Confira e salve de novo para manter a sua versão.
						</p>
					{/if}
				{/snippet}
			</EncounterForm>
		{/key}
	</div>

	<section class="card p-4 sm:p-6" aria-labelledby="changes-title">
		<h2 id="changes-title" class="font-semibold">Histórico de alterações</h2>
		<ol class="mt-3 space-y-3 text-sm" data-testid="change-history">
			{#each data.changes as change, i (i)}
				<li class="border-l-2 border-slate-200 pl-3">
					<p>
						<span class="font-medium">{actionLabel[change.action]}</span>
						por {change.actorName} em {formatDateTime(change.at)}
					</p>
					{#if change.action === 'update' && change.before}
						<details class="mt-1">
							<summary class="cursor-pointer text-brand-700">Ver versão anterior</summary>
							<div class="mt-2 rounded-lg bg-slate-50 p-3">
								<p class="text-slate-600">Data: {formatDate(change.before.occurredOn)}</p>
								{#if !isChange}<p class="mt-1 whitespace-pre-wrap break-words">{change.before.note}</p>{/if}
							</div>
						</details>
					{/if}
				</li>
			{/each}
		</ol>
	</section>

	<ConfirmDelete
		title={`Excluir ${noun}`}
		description={isChange
			? 'A alteração de prescrição deixa de aparecer no histórico do paciente.'
			: 'A consulta deixa de aparecer no histórico do paciente.'}
		buttonLabel={`Excluir ${noun}`}
		confirmLabel={`Sim, excluir ${noun}`}
		blocked={d.blockedBy.length > 0 || !!(form && 'deleteBlocked' in form)}
	>
		{#snippet warning()}
			<div role="alert" class="mt-3 rounded-lg border-2 border-red-600 bg-red-50 p-4 text-red-900" data-testid="delete-warning">
				<p class="font-semibold">Atenção: excluir esta {noun} não pode ser desfeito.</p>
				{#if hasPrescriptionChanges}
					<p class="mt-2 text-sm">As mudanças que ela fez na prescrição também serão desfeitas:</p>
					<ul class="mt-1 list-disc space-y-0.5 pl-5 text-sm">
						{#each d.started as name, i (i)}<li>{name} deixa de constar como iniciado</li>{/each}
						{#each d.changed as c, i (i)}<li>{c.to} volta a ser {c.from}</li>{/each}
						{#each d.stopped as name, i (i)}<li>{name} volta para a prescrição</li>{/each}
					</ul>
				{/if}
				{#if d.blockedBy.length > 0}
					<p class="mt-2 text-sm font-semibold">Não é possível excluir agora:</p>
					<ul class="mt-1 list-disc space-y-0.5 pl-5 text-sm">
						{#each d.blockedBy as b, i (i)}
							<li>{b.medicationName} já foi alterado na consulta de {formatDate(b.occurredOn)}. Ajuste aquela consulta primeiro.</li>
						{/each}
					</ul>
				{/if}
			</div>
		{/snippet}
	</ConfirmDelete>
</div>
