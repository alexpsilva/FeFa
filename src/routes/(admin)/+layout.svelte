<script lang="ts">
	import Flash from '#lib/components/Flash.svelte';
	import UserMenu from '#lib/components/UserMenu.svelte';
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
			<UserMenu name={data.admin.name} email={data.admin.email} />
		</div>
	</header>

	<main
		class={[
			'mx-auto w-full flex-1',
			wide ? 'max-w-none p-0' : 'max-w-4xl px-4 pt-4 pb-[calc(2rem+env(safe-area-inset-bottom))] sm:pt-6'
		]}
	>
		<Flash flash={data.flash} />
		{@render children()}
	</main>
</div>
