<script lang="ts">
	import Pagination from '#lib/components/Pagination.svelte';
	import { formatAge, formatCpf, formatDate, formatDateLong, formatPhone } from '#lib/format.ts';

	let { data } = $props();
	const p = $derived(data.patient);
</script>

<svelte:head><title>{p.name} · FeFa</title></svelte:head>

<div class="space-y-6">
	<a href="/pacientes" class="text-sm font-medium text-brand-700 hover:underline">← Pacientes</a>

	<section class="card p-4 sm:p-6" aria-labelledby="patient-name">
		<div class="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
			<div>
				<h1 id="patient-name" class="text-2xl font-semibold break-words">{p.name}</h1>
				{#if p.birthDate}
					<p class="mt-1 text-slate-600">{formatAge(p.birthDate)} · nascimento {formatDate(p.birthDate)}</p>
				{/if}
			</div>
			<a href={`/pacientes/${p.id}/editar`} class="btn-secondary">Editar dados</a>
		</div>

		<dl class="mt-4 grid gap-4 text-sm sm:grid-cols-2">
			<div>
				<dt class="font-medium text-slate-500">CPF</dt>
				<dd class="mt-0.5">{p.cpf ? formatCpf(p.cpf) : '—'}</dd>
			</div>
			<div>
				<dt class="font-medium text-slate-500">Telefones</dt>
				<dd class="mt-0.5">
					{#if p.phones.length}
						<ul>
							{#each p.phones as phone, i (i)}
								<li><a class="text-brand-700 hover:underline" href={`tel:${phone.replace(/[^\d+]/g, '')}`}>{formatPhone(phone)}</a></li>
							{/each}
						</ul>
					{:else}—{/if}
				</dd>
			</div>
			<div class="sm:col-span-2">
				<dt class="font-medium text-slate-500">Endereço</dt>
				<dd class="mt-0.5 break-words">{p.address ?? '—'}</dd>
			</div>
			{#if p.note}
				<div class="sm:col-span-2">
					<dt class="font-medium text-slate-500">Observações</dt>
					<dd class="mt-0.5 whitespace-pre-wrap break-words">{p.note}</dd>
				</div>
			{/if}
		</dl>
	</section>

	<section class="space-y-3" aria-labelledby="history-title">
		<div class="flex flex-wrap items-center justify-between gap-3">
			<h2 id="history-title" class="text-xl font-semibold">Consultas</h2>
			<a href={`/pacientes/${p.id}/consultas/nova`} class="btn-primary">+ Nova consulta</a>
		</div>

		{#if data.encounters.total > 1}
			<div class="flex gap-2 text-sm" role="group" aria-label="Ordem das consultas">
				<a
					href="?"
					class={['rounded-full px-3 py-1.5', data.order === 'desc' ? 'bg-brand-700 text-white' : 'bg-white text-slate-700 ring-1 ring-slate-300']}
					aria-current={data.order === 'desc' ? 'true' : undefined}>Mais recentes primeiro</a
				>
				<a
					href="?ordem=antigas"
					class={['rounded-full px-3 py-1.5', data.order === 'asc' ? 'bg-brand-700 text-white' : 'bg-white text-slate-700 ring-1 ring-slate-300']}
					aria-current={data.order === 'asc' ? 'true' : undefined}>Mais antigas primeiro</a
				>
			</div>
		{/if}

		{#if data.encounters.items.length === 0}
			<div class="card p-6 text-center text-slate-600">Nenhuma consulta registrada ainda.</div>
		{:else}
			<ol class="space-y-3" data-testid="encounter-list">
				{#each data.encounters.items as encounter (encounter.id)}
					<li class="card p-4 sm:p-5">
						<div class="flex items-start justify-between gap-3">
							<h3 class="font-semibold">
								<time datetime={encounter.occurredOn}>{formatDateLong(encounter.occurredOn)}</time>
							</h3>
							<a
								href={`/pacientes/${p.id}/consultas/${encounter.id}`}
								class="shrink-0 text-sm font-semibold text-brand-700 hover:underline"
								aria-label={`Editar consulta de ${formatDate(encounter.occurredOn)}`}>Editar</a
							>
						</div>
						<p class="mt-2 whitespace-pre-wrap break-words text-slate-800">{encounter.note}</p>
						{#if encounter.updatedAt.getTime() - encounter.createdAt.getTime() > 1000}
							<p class="mt-2 text-xs text-slate-500">Editada</p>
						{/if}
					</li>
				{/each}
			</ol>
			<Pagination page={data.encounters.page} pageSize={data.encounters.pageSize} total={data.encounters.total} label="consultas" />
		{/if}
	</section>
</div>
