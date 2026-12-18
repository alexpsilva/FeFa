<script lang="ts">
	import PatientForm from '#lib/components/PatientForm.svelte';
	import ConfirmDelete from '#lib/components/ConfirmDelete.svelte';

	let { data, form } = $props();
	const href = $derived(`/pacientes/${data.patient.id}`);
</script>

<svelte:head><title>Editar {data.patient.name} · FeFa</title></svelte:head>

<div class="space-y-4">
	<a {href} class="text-sm font-medium text-brand-700 hover:underline">← {data.patient.name}</a>
	<h1 class="text-2xl font-semibold">Editar dados do paciente</h1>

	<div class="card p-4 sm:p-6">
		{#key form}
			<PatientForm
				action="?/save"
				values={form?.values ?? data.patient}
				errors={form && 'errors' in form ? form.errors : {}}
				submitLabel="Salvar alterações"
				cancelHref={href}
			>
				{#snippet hidden()}
					<input type="hidden" name="updatedAt" value={form && 'updatedAt' in form ? form.updatedAt : data.patient.updatedAt} />
				{/snippet}
				{#snippet before()}
					{#if form && 'conflict' in form}
						<p role="alert" class="rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">
							Estes dados foram alterados em outra janela depois que você abriu esta página. O que você digitou
							continua abaixo, mas ainda não foi salvo. Confira e salve de novo para manter a sua versão.
						</p>
					{/if}
				{/snippet}
			</PatientForm>
		{/key}
	</div>

	<ConfirmDelete
		title="Excluir paciente"
		description="O paciente e as consultas dele deixam de aparecer para você. Os registros ficam guardados e só o suporte pode recuperá-los."
		buttonLabel="Excluir paciente"
		confirmLabel="Sim, excluir paciente"
	/>
</div>
