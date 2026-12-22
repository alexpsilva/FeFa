<script lang="ts">
	import Pagination from '#lib/components/Pagination.svelte';
	import { formatAge, formatDate } from '#lib/format.ts';

	/** The notes on one line: the list crops whatever does not fit. */
	const oneLine = (text: string | null) => text?.replace(/\s+/g, ' ').trim() || null;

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
				{@const note = oneLine(patient.notePreview)}
				<li>
					<a
						href={`/pacientes/${patient.id}`}
						class="grid grid-cols-1 gap-y-1 px-4 py-3 hover:bg-slate-50 focus-visible:bg-slate-50 focus-visible:outline-none sm:grid-cols-[minmax(0,1fr)_auto] sm:gap-x-4"
					>
						<!-- Name, then age and notes (what identifies the patient); the last consultation sits
						     on the right on a laptop and last on a phone -->
						<span class="font-medium text-slate-900">{patient.name}</span>
						<span class="order-last text-sm text-slate-600 sm:order-none sm:self-baseline">
							{#if patient.lastEncounterOn}Última consulta {formatDate(patient.lastEncounterOn)}{:else}Sem consultas{/if}
						</span>
						{#if patient.birthDate || note}
							<span class="flex min-w-0 gap-x-3 text-sm text-slate-600 sm:col-span-2">
								{#if patient.birthDate}<span class="shrink-0">{formatAge(patient.birthDate)}</span>{/if}
								{#if note}<span class="min-w-0 truncate text-slate-500" data-testid="patient-note">{note}</span>{/if}
							</span>
						{/if}
					</a>
				</li>
			{/each}
		</ul>
		<Pagination page={data.page} pageSize={data.pageSize} total={data.total} label="pacientes" />
	{/if}
</div>
