<script lang="ts">
	import { formatDateTime } from '#lib/format.ts';
	import { ROLE_LABEL } from '#lib/userLabels.ts';

	let { data } = $props();
	const user = $derived(data.user);
	const inSetup = $derived(user.startedAt === null);
	// A test doctor in setup is only looked at, like a real doctor
	const isTest = $derived(user.testExpiresAt !== null && !inSetup);
	const mode = $derived(isTest ? 'Entrar como' : 'Ver como');
</script>

<svelte:head><title>{mode} {user.name} · FeFa</title></svelte:head>

<!-- Laptop: the record on the left, the user's own FeFa on the right. Phone: the user's FeFa fills the screen. -->
<div class="flex h-[calc(100dvh-3.5rem-env(safe-area-inset-top))] flex-col lg:flex-row" data-testid="view-as-screen">
	<aside class="shrink-0 border-b border-slate-200 bg-white lg:w-96 lg:overflow-y-auto lg:border-r lg:border-b-0">
		<div class="flex items-center justify-between gap-3 px-4 py-2 lg:hidden">
			<span class="min-w-0 truncate text-sm font-medium">{user.name}</span>
			<a class="shrink-0 text-sm font-medium text-brand-700 underline" href={`/usuarios/${user.id}`}>Voltar ao cadastro</a>
		</div>
		<div class="hidden space-y-4 p-4 lg:block">
			<a href={`/usuarios/${user.id}`} class="text-sm font-medium text-brand-700 hover:underline">← Voltar ao cadastro</a>
			<div>
				<h1 class="text-xl font-semibold">{user.name}</h1>
				{#if user.testExpiresAt}
					<p class="text-sm text-slate-600">Médico de teste · apagado em {formatDateTime(user.testExpiresAt)}</p>
				{:else}
					<p class="text-sm text-slate-600">{user.email}</p>
					<p class="text-sm text-slate-600">{ROLE_LABEL[user.role]} · {user.active ? 'Ativo' : 'Desativado'}</p>
				{/if}
			</div>
			{#if isTest}
				<p class="rounded-lg border border-sky-300 bg-sky-50 p-3 text-sm text-sky-900">
					À direita está o FeFa como este médico de teste, com permissão completa: as gravações valem, e tudo é apagado
					quando ele expirar.
				</p>
			{:else if inSetup}
				<p class="rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">
					Consultório em configuração: à direita estão os dados de {user.name}, como ficarão depois de iniciar, somente para leitura.
					Nada pode ser gravado.
				</p>
			{:else}
				<p class="rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">
					À direita está o FeFa exatamente como {user.name} vê, somente para leitura. Nada pode ser
					gravado.
				</p>
			{/if}
			<form method="POST" action="?/exit">
				<button class="btn-secondary w-full" type="submit">Sair do modo {mode}</button>
			</form>
		</div>
	</aside>
	<iframe class="min-h-0 w-full flex-1 border-0 bg-slate-50" src="/pacientes" title={`FeFa como ${user.name}`}></iframe>
</div>
