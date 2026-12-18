<script lang="ts">
	import ConfirmDelete from '#lib/components/ConfirmDelete.svelte';
	import EncounterForm from '#lib/components/EncounterForm.svelte';
	import { formatDate, formatDateTime } from '#lib/format.ts';

	let { data, form } = $props();
	const href = $derived(`/pacientes/${data.patient.id}`);
	const actionLabel = { create: 'Registrada', update: 'Alterada', delete: 'Excluída', restore: 'Recuperada' } as const;
</script>

<svelte:head><title>Consulta de {formatDate(data.encounter.occurredOn)} · {data.patient.name} · FeFa</title></svelte:head>

<div class="space-y-4">
	<a {href} class="text-sm font-medium text-brand-700 hover:underline">← {data.patient.name}</a>
	<h1 class="text-2xl font-semibold">Editar consulta</h1>

	<div class="card p-4 sm:p-6">
		{#key form}
			<EncounterForm
				action="?/save"
				values={form?.values ?? data.encounter}
				errors={form && 'errors' in form ? form.errors : {}}
				submitLabel="Salvar alterações"
				cancelHref={href}
			>
				{#snippet hidden()}
					<input type="hidden" name="updatedAt" value={form && 'updatedAt' in form ? form.updatedAt : data.encounter.updatedAt} />
				{/snippet}
				{#snippet before()}
					{#if form && 'conflict' in form}
						<p role="alert" class="rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">
							Esta consulta foi alterada em outra janela depois que você abriu esta página. O seu texto continua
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
								<p class="mt-1 whitespace-pre-wrap break-words">{change.before.note}</p>
							</div>
						</details>
					{/if}
				</li>
			{/each}
		</ol>
	</section>

	<ConfirmDelete
		title="Excluir consulta"
		description="A consulta deixa de aparecer no histórico do paciente. O registro fica guardado e só o suporte pode recuperá-lo."
		buttonLabel="Excluir consulta"
		confirmLabel="Sim, excluir consulta"
	/>
</div>
