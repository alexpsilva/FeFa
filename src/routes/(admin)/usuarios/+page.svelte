<script lang="ts">
	import { enhance } from '$app/forms';
	import FieldError from '#lib/components/FieldError.svelte';
	import { formatDateTime } from '#lib/format.ts';
	import { ROLE_LABEL } from '#lib/userLabels.ts';

	let { data, form } = $props();
</script>

<svelte:head><title>Usuários · FeFa</title></svelte:head>

<div class="space-y-4">
	<div class="flex items-center justify-between gap-3">
		<h1 class="text-2xl font-semibold">Usuários</h1>
		<a href="/usuarios/novo" class="btn-primary">+ Novo usuário</a>
	</div>

	<ul class="card divide-y divide-slate-200" data-testid="user-list">
		{#each data.users as user (user.id)}
			<li>
				<a href={`/usuarios/${user.id}`} class="flex flex-col gap-1 px-4 py-3 hover:bg-slate-50 sm:flex-row sm:items-center sm:justify-between">
					<span class="min-w-0">
						<span class={['block truncate font-medium', user.active ? 'text-slate-900' : 'text-slate-500']}>{user.name}</span>
						<span class="block truncate text-sm text-slate-600">{user.email}</span>
					</span>
					<span class="flex shrink-0 gap-2 text-xs font-medium">
						<span class={['rounded-full px-2 py-0.5', user.role === 'admin' ? 'bg-brand-50 text-brand-800' : 'bg-slate-100 text-slate-700']}>
							{ROLE_LABEL[user.role]}
						</span>
						{#if user.role === 'doctor' && user.startedAt === null}
							<span class="rounded-full bg-amber-50 px-2 py-0.5 text-amber-800">Em configuração</span>
						{/if}
						<span class={['rounded-full px-2 py-0.5', user.active ? 'bg-emerald-50 text-emerald-800' : 'bg-red-50 text-red-800']}>
							{user.active ? 'Ativo' : 'Desativado'}
						</span>
					</span>
				</a>
			</li>
		{/each}
	</ul>

	<section class="card space-y-3 p-4 sm:p-6" aria-labelledby="test-title">
		<div>
			<h2 id="test-title" class="font-semibold">Médicos de teste</h2>
			<p class="mt-1 text-sm text-slate-600">
				Para testar qualquer fluxo de médico com “Entrar como”, gravando de verdade. Não entram com Google e são apagados de vez,
				com todos os dados, 7 dias depois de criados.
			</p>
		</div>
		{#if data.testDoctors.length}
			<ul class="divide-y divide-slate-200 rounded-lg border border-slate-200" data-testid="test-doctor-list">
				{#each data.testDoctors as doctor (doctor.id)}
					<li>
						<a href={`/usuarios/${doctor.id}`} class="flex flex-col gap-1 px-3 py-2 hover:bg-slate-50 sm:flex-row sm:items-center sm:justify-between">
							<span class="truncate font-medium">{doctor.name}</span>
							<span class="shrink-0 text-sm text-slate-600">
								<span class="mr-1 rounded-full bg-sky-50 px-2 py-0.5 text-xs font-medium text-sky-800">Teste</span>
								{#if doctor.startedAt === null}<span class="mr-1 rounded-full bg-amber-50 px-2 py-0.5 text-xs font-medium text-amber-800">Em configuração</span>{/if}
								apagado em {formatDateTime(doctor.testExpiresAt!)}
							</span>
						</a>
					</li>
				{/each}
			</ul>
		{/if}
		<form method="POST" action="?/createTest" use:enhance class="flex flex-col gap-2 sm:flex-row sm:items-start" novalidate>
			<div class="flex-1">
				<label class="label" for="test-name">Nome do médico de teste</label>
				<input
					class="field"
					id="test-name"
					name="name"
					value={form && 'testName' in form ? form.testName : ''}
					autocomplete="off"
					aria-invalid={form && 'testErrors' in form ? 'true' : undefined}
					aria-describedby={form && 'testErrors' in form ? 'test-name-error' : undefined}
				/>
				<FieldError id="test-name-error" message={form && 'testErrors' in form ? form.testErrors?.name : undefined} />
			</div>
			<button class="btn-secondary sm:mt-6" type="submit">Criar médico de teste</button>
		</form>
	</section>
</div>
