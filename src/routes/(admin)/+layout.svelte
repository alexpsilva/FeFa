<script lang="ts">
	import Flash from '#lib/components/Flash.svelte';
	import { page } from '$app/state';

	let { data, children } = $props();
	// The "Ver como" screen uses the whole width for its two panes
	const wide = $derived(page.route.id?.endsWith('/ver-como') ?? false);
</script>

<div class="flex min-h-dvh flex-col">
	<header class="sticky top-0 z-20 border-b border-slate-200 bg-white/95 backdrop-blur pt-[env(safe-area-inset-top)]">
		<div class={['mx-auto flex h-14 items-center justify-between gap-3 px-4', wide ? 'max-w-none' : 'max-w-4xl']}>
			<div class="flex items-center gap-4">
				<a href="/usuarios" class="text-xl font-bold tracking-tight text-brand-700">FeFa</a>
				<a href="/usuarios" class="text-sm font-medium text-slate-700 hover:text-brand-700">Usuários</a>
			</div>
			<div class="flex min-w-0 items-center gap-3">
				<span class="hidden truncate text-sm text-slate-600 sm:inline" title={data.admin.email ?? undefined}>{data.admin.name}</span>
				<form method="POST" action="/logout">
					<button class="btn-secondary min-h-9 px-3 py-1" type="submit">Sair</button>
				</form>
			</div>
		</div>
	</header>

	<main
		class={[
			'mx-auto w-full flex-1',
			wide ? 'max-w-none p-0' : 'max-w-4xl px-4 pt-4 pb-[calc(2rem+env(safe-area-inset-bottom))] sm:pt-6'
		]}
	>
		<Flash message={data.flash} />
		{@render children()}
	</main>
</div>
