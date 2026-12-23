<script lang="ts">
	import ExportPrescription from '#lib/components/ExportPrescription.svelte';
	import Pagination from '#lib/components/Pagination.svelte';
	import { formatAge, formatCpf, formatDate, formatDateLong, formatDateTime, formatPhone } from '#lib/format.ts';
	import { describeChange } from '#lib/prescription.ts';

	let { data, form } = $props();
	const p = $derived(data.patient);
	const issuedFor = (encounterId: string | null) => data.issued.filter((i) => i.encounterId === encounterId);
	const exportError = (encounterId: string | null) => (form?.exportError && form.exportFor === encounterId ? form.exportError : null);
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
		{#if data.sameCpf.length}
			<div class="mt-4 rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900" data-testid="possible-duplicate">
				<p class="font-medium">Possível duplicado: o mesmo CPF está em</p>
				<ul class="mt-1">
					{#each data.sameCpf as other (other.id)}
						<li><a class="underline" href={`/pacientes/${other.id}`}>{other.name}</a></li>
					{/each}
				</ul>
			</div>
		{/if}
		{#if p.imported}
			<p class="mt-3 text-xs text-slate-500">Importado do sistema anterior do consultório.</p>
		{/if}
	</section>

	<section class="card p-4 sm:p-6" aria-labelledby="prescription-title" data-testid="current-prescription">
		<div class="flex flex-wrap items-center justify-between gap-3">
			<h2 id="prescription-title" class="text-xl font-semibold">Prescrição atual</h2>
			<a href={`/pacientes/${p.id}/prescricao/nova`} class="btn-secondary">Alterar prescrição</a>
		</div>
		{#if data.prescription.length === 0}
			<p class="mt-3 text-sm text-slate-600">Nenhum remédio em uso registrado.</p>
		{:else}
			<ul class="mt-3 divide-y divide-slate-200">
				{#each data.prescription as item (item.id)}
					<li class="py-2.5">
						<p class="font-medium break-words">
							{item.medicationName}
							{#if item.fromOtherDoctor}
								<span class="ml-1 rounded bg-slate-100 px-1.5 py-0.5 text-xs font-normal text-slate-700"
									>outro médico{item.otherDoctorName ? `: ${item.otherDoctorName}` : ''}</span
								>
							{/if}
							{#if item.endsOn}
								<span class="ml-1 rounded bg-amber-50 px-1.5 py-0.5 text-xs font-normal text-amber-800"
									>até {formatDate(item.endsOn)}</span
								>
							{/if}
						</p>
						<p class="text-sm break-words text-slate-600">
							{item.dosage ?? 'Sem posologia registrada'}{#if item.since}<span class="text-slate-500">
									· desde {formatDate(item.since)}</span
								>{/if}
						</p>
					</li>
				{/each}
			</ul>
			{#if data.canWrite}
				<div class="mt-3 border-t border-slate-200 pt-3">
					<ExportPrescription
						patientId={p.id}
						hasTemplate={data.hasTemplate}
						hasAddress={data.hasAddress}
						hasOtherDoctors={data.prescription.some((i) => i.fromOtherDoctor)}
						error={exportError(null)}
					/>
				</div>
			{/if}
		{/if}
	</section>

	{#if data.issued.length > 0}
		<section class="card p-4 sm:p-6" aria-labelledby="issued-title" data-testid="issued-prescriptions">
			<h2 id="issued-title" class="text-xl font-semibold">Receitas emitidas</h2>
			<ul class="mt-3 divide-y divide-slate-200 text-sm">
				{#each data.issued as item (item.id)}
					<li class="flex flex-wrap items-center justify-between gap-2 py-2.5">
						<span>
							<span class="font-medium">{formatDate(item.prescribedOn)}</span>
							<span class="text-slate-600">
								· {item.encounterOn
									? `após a ${item.encounterIsChange ? 'alteração de prescrição' : 'consulta'} de ${formatDate(item.encounterOn)}`
									: 'prescrição atual'}
								{#if item.includesOtherDoctors}· com outros médicos{/if}
								{#if item.pages > 1}· {item.pages} páginas{/if}
							</span>
							<span class="block text-xs text-slate-500">Gerada em {formatDateTime(item.createdAt)}</span>
						</span>
						<span class="flex gap-3">
							<a class="font-medium text-brand-700 hover:underline" href={`/pacientes/${p.id}/receitas/${item.id}`} target="_blank" rel="noopener">Abrir</a>
							<a class="font-medium text-brand-700 hover:underline" href={`/pacientes/${p.id}/receitas/${item.id}?baixar=1`}>Baixar</a>
						</span>
					</li>
				{/each}
			</ul>
		</section>
	{/if}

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
							<div>
								<h3 class="font-semibold">
									<time datetime={encounter.occurredOn}>{formatDateLong(encounter.occurredOn)}</time>
								</h3>
								{#if encounter.kind === 'prescription_change'}
									<p class="text-sm text-slate-600" data-testid="prescription-change-label">Alteração de prescrição</p>
								{/if}
							</div>
							<a
								href={`/pacientes/${p.id}/consultas/${encounter.id}`}
								class="shrink-0 text-sm font-semibold text-brand-700 hover:underline"
								aria-label={`Editar ${encounter.kind === 'prescription_change' ? 'alteração de prescrição' : 'consulta'} de ${formatDate(encounter.occurredOn)}`}
								>Editar</a
							>
						</div>
						{#if encounter.note}
							<p class="mt-2 whitespace-pre-wrap break-words text-slate-800">{encounter.note}</p>
						{/if}
						{#if encounter.changes.started.length + encounter.changes.changed.length + encounter.changes.stopped.length > 0}
							<ul class="mt-3 flex flex-wrap gap-1.5 text-xs" aria-label="Mudanças na prescrição" data-testid="prescription-changes">
								{#each encounter.changes.started as item (item.id)}
									<li class="rounded-md bg-emerald-50 px-2 py-1 text-emerald-800">
										Iniciou {item.medicationName}{item.fromOtherDoctor ? ' (outro médico)' : ''}
									</li>
								{/each}
								{#each encounter.changes.changed as change (change.to.id)}
									<li class="rounded-md bg-sky-50 px-2 py-1 text-sky-800">
										{describeChange(change.from, change.to)}
									</li>
								{/each}
								{#each encounter.changes.stopped as item (item.id)}
									<li class="rounded-md bg-red-50 px-2 py-1 text-red-800">Suspendeu {item.medicationName}</li>
								{/each}
							</ul>
						{:else if encounter.after.length > 0}
							<p class="mt-3 text-xs text-slate-500">Prescrição sem mudanças</p>
						{/if}
						{#if encounter.after.length > 0}
							<details class="mt-2 text-sm">
								<summary class="cursor-pointer font-medium text-brand-700"
									>Ver prescrição após esta {encounter.kind === 'prescription_change' ? 'alteração' : 'consulta'} ({encounter.after.length})</summary
								>
								<ul class="mt-2 space-y-1 rounded-lg bg-slate-50 p-3">
									{#each encounter.after as item (item.id)}
										<li class="break-words">
											<span class="font-medium">{item.medicationName}</span>{#if item.dosage}<span
													class="text-slate-600">: {item.dosage}</span
												>{/if}{#if item.fromOtherDoctor}<span class="text-slate-500"> (outro médico)</span>{/if}
										</li>
									{/each}
								</ul>
								{#if data.canWrite}
									<div class="mt-2">
										<ExportPrescription
											patientId={p.id}
											encounterId={encounter.id}
											hasTemplate={data.hasTemplate}
											hasAddress={data.hasAddress}
											hasOtherDoctors={encounter.after.some((i) => i.fromOtherDoctor)}
											error={exportError(encounter.id)}
										/>
									</div>
								{/if}
							</details>
						{/if}
						{#if issuedFor(encounter.id).length > 0}
							<p class="mt-2 text-xs text-slate-600">
								Receitas emitidas:
								{#each issuedFor(encounter.id) as item, i (item.id)}{i > 0 ? ', ' : ' '}<a
										class="font-medium text-brand-700 hover:underline"
										href={`/pacientes/${p.id}/receitas/${item.id}?baixar=1`}>{formatDateTime(item.createdAt)}</a
									>{/each}
							</p>
						{/if}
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
