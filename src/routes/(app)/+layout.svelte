<script lang="ts">
	import Flash from '#lib/components/Flash.svelte';

	let { data, children } = $props();
</script>

<div class="flex min-h-dvh flex-col">
	<header class="sticky top-0 z-20 border-b border-slate-200 bg-white/95 backdrop-blur pt-[env(safe-area-inset-top)]">
		<div class="mx-auto flex h-14 max-w-4xl items-center justify-between gap-3 px-4">
			<a href="/pacientes" class="text-xl font-bold tracking-tight text-brand-700">FeFa</a>
			<div class="flex min-w-0 items-center gap-3">
				<span class="hidden truncate text-sm text-slate-600 sm:inline" title={data.doctor.email}>{data.doctor.name}</span>
				<form method="POST" action="/logout">
					<button class="btn-secondary min-h-9 px-3 py-1" type="submit">Sair</button>
				</form>
			</div>
		</div>
	</header>

	<main class="mx-auto w-full max-w-4xl flex-1 px-4 pt-4 pb-[calc(2rem+env(safe-area-inset-bottom))] sm:pt-6">
		<Flash message={data.flash} />
		{@render children()}
	</main>
</div>
