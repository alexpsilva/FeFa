<script lang="ts">
	import Flash from '#lib/components/Flash.svelte';
	import { formatDateTime } from '#lib/format.ts';

	let { data, children } = $props();
</script>

<!-- In "Ver como" nothing is preloaded on hover, so the access record lists only pages the admin opened -->
<div class="flex min-h-dvh flex-col" data-sveltekit-preload-data={data.viewAs ? 'off' : 'hover'}>
	{#if data.viewAs}
		<div
			class={[
				'border-b px-4 py-2 text-sm',
				data.viewAs.canWrite ? 'border-sky-300 bg-sky-50 text-sky-900' : 'border-amber-300 bg-amber-50 text-amber-900'
			]}
			data-testid="view-as-banner"
		>
			<div class="mx-auto flex max-w-4xl flex-wrap items-center justify-between gap-x-3 gap-y-1">
				{#if data.viewAs.canWrite}
					<span>
						Usando como <strong>{data.viewAs.name}</strong> · médico de teste, as gravações valem
						{#if data.viewAs.expiresAt}· apagado em {formatDateTime(data.viewAs.expiresAt)}{/if}
					</span>
				{:else}
					<span>Vendo como <strong>{data.viewAs.name}</strong> · somente leitura</span>
				{/if}
				<a class="font-medium underline" href={`/usuarios/${data.viewAs.id}`} target="_top">Voltar ao cadastro</a>
			</div>
		</div>
	{/if}
	<header class="sticky top-0 z-20 border-b border-slate-200 bg-white/95 backdrop-blur pt-[env(safe-area-inset-top)]">
		<div class="mx-auto flex h-14 max-w-4xl items-center justify-between gap-3 px-4">
			<a href="/pacientes" class="text-xl font-bold tracking-tight text-brand-700">FeFa</a>
			<div class="flex min-w-0 items-center gap-3">
				<a href="/modelo-receita" class="shrink-0 text-sm font-medium text-brand-700 hover:underline">Modelo de receita</a>
				<span class="hidden truncate text-sm text-slate-600 sm:inline" title={data.doctor.email ?? undefined}>{data.doctor.name}</span>
				{#if !data.viewAs}
					<form method="POST" action="/logout">
						<button class="btn-secondary min-h-9 px-3 py-1" type="submit">Sair</button>
					</form>
				{/if}
			</div>
		</div>
	</header>

	<main class="mx-auto w-full max-w-4xl flex-1 px-4 pt-4 pb-[calc(2rem+env(safe-area-inset-bottom))] sm:pt-6">
		<Flash message={data.flash} />
		{@render children()}
	</main>
</div>
