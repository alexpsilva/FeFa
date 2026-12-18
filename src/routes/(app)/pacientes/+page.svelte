<script lang="ts">
	import Pagination from '#lib/components/Pagination.svelte';
	import { formatAge, formatCpf, formatDate, formatPhone } from '#lib/format.ts';

	let { data } = $props();
</script>

<svelte:head><title>Pacientes · FeFa</title></svelte:head>

<div class="space-y-4">
	<div class="flex items-center justify-between gap-3">
		<h1 class="text-2xl font-semibold">Pacientes</h1>
		<a href="/pacientes/novo" class="btn-primary">+ Novo paciente</a>
	</div>

	<form method="GET" role="search" class="flex gap-2" data-sveltekit-keepfocus data-sveltekit-replacestate>
		<label for="busca" class="sr-only">Buscar paciente</label>
		<input
			id="busca"
			name="busca"
			type="search"
			class="field"
			placeholder="Buscar por nome, CPF ou telefone"
			value={data.query}
			autocomplete="off"
			enterkeyhint="search"
		/>
		<button class="btn-secondary" type="submit">Buscar</button>
	</form>

	{#if data.items.length === 0}
		<div class="card p-6 text-center text-slate-600">
			{#if data.query}
				Nenhum paciente encontrado para “{data.query}”.
			{:else}
				Você ainda não tem pacientes. <a class="font-semibold text-brand-700 underline" href="/pacientes/novo">Cadastre o primeiro.</a>
			{/if}
		</div>
	{:else}
		<p class="text-sm text-slate-600">
			{#if data.query}{data.total} {data.total === 1 ? 'resultado' : 'resultados'}{:else}Atualizados recentemente{/if}
		</p>
		<ul class="card divide-y divide-slate-200 overflow-hidden" data-testid="patient-list">
			{#each data.items as patient (patient.id)}
				<li>
					<a href={`/pacientes/${patient.id}`} class="block px-4 py-3 hover:bg-slate-50 focus-visible:bg-slate-50 focus-visible:outline-none">
						<div class="flex flex-col gap-1 sm:flex-row sm:items-baseline sm:justify-between sm:gap-4">
							<span class="font-medium text-slate-900">{patient.name}</span>
							<span class="text-sm text-slate-600">
								{#if patient.lastEncounterOn}Última consulta {formatDate(patient.lastEncounterOn)}{:else}Sem consultas{/if}
							</span>
						</div>
						<div class="mt-1 flex flex-wrap gap-x-4 gap-y-1 text-sm text-slate-600">
							{#if patient.birthDate}<span>{formatAge(patient.birthDate)} · {formatDate(patient.birthDate)}</span>{/if}
							{#if patient.cpf}<span>CPF {formatCpf(patient.cpf)}</span>{/if}
							{#if patient.phones[0]}<span>{formatPhone(patient.phones[0])}</span>{/if}
						</div>
					</a>
				</li>
			{/each}
		</ul>
		<Pagination page={data.page} pageSize={data.pageSize} total={data.total} label="pacientes" />
	{/if}
</div>
