<script lang="ts">
	import { onMount } from 'svelte';
	import { page } from '$app/state';

	// Inside the admin's "Ver como" frame, "back" means the doctor's patient list, not the admin's home
	let home = $state('/');
	onMount(() => {
		if (window.self !== window.top) home = '/pacientes';
	});
	const known = $derived(page.status >= 400);
</script>

<svelte:head><title>Erro · FeFa</title></svelte:head>

<main class="mx-auto flex min-h-dvh max-w-md flex-col items-center justify-center gap-4 p-6 text-center">
	{#if known}<p class="text-sm font-semibold text-brand-700">Erro {page.status}</p>{/if}
	<h1 class="text-2xl font-semibold">
		{page.status === 404 ? 'Não encontramos esta página.' : 'Algo deu errado.'}
	</h1>
	{#if page.status !== 404 && page.error?.message}
		<p class="text-slate-600">{page.error.message}</p>
	{/if}
	<a href={home} class="btn-primary">Voltar ao início</a>
</main>
