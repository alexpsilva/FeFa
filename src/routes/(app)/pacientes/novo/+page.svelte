<script lang="ts">
	import PatientForm from '#lib/components/PatientForm.svelte';
	import { formatCpf, formatDate } from '#lib/format.ts';

	let { form } = $props();

	const empty = { name: '', birthDate: '', cpf: '', phones: [], address: '', note: '' };
</script>

<svelte:head><title>Novo paciente · FeFa</title></svelte:head>

<div class="space-y-4">
	<a href="/pacientes" class="text-sm font-medium text-brand-700 hover:underline">← Pacientes</a>
	<h1 class="text-2xl font-semibold">Novo paciente</h1>

	<div class="card p-4 sm:p-6">
		{#key form}
			<PatientForm
				values={form?.values ?? empty}
				errors={form && 'errors' in form ? form.errors : {}}
				submitLabel={form && 'duplicates' in form ? 'Cadastrar mesmo assim' : 'Cadastrar paciente'}
				cancelHref="/pacientes"
			>
				{#snippet hidden()}
					{#if form && 'duplicates' in form}
						<input type="hidden" name="confirmDuplicate" value="yes" />
					{/if}
				{/snippet}
				{#snippet before()}
					{#if form && 'duplicates' in form && form.duplicates}
						<div role="alert" class="rounded-lg border border-amber-300 bg-amber-50 p-4 text-sm text-amber-900" data-testid="duplicate-warning">
							<p class="font-semibold">Já existe paciente com o mesmo nome ou CPF.</p>
							<p class="mt-1">Confira se não é a mesma pessoa. Se for outra pessoa, você pode cadastrar mesmo assim.</p>
							<ul class="mt-2 space-y-1">
								{#each form.duplicates as d (d.id)}
									<li>
										<a class="font-medium underline" href={`/pacientes/${d.id}`} target="_blank" rel="noopener">{d.name}</a>
										{#if d.birthDate}· nascimento {formatDate(d.birthDate)}{/if}
										{#if d.cpf}· CPF {formatCpf(d.cpf)}{/if}
									</li>
								{/each}
							</ul>
						</div>
					{/if}
				{/snippet}
			</PatientForm>
		{/key}
	</div>
</div>
