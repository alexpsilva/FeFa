<script lang="ts">
	import { page } from '$app/state';
</script>

<svelte:head><title>Erro · FeFa</title></svelte:head>

<main class="mx-auto flex min-h-dvh max-w-md flex-col items-center justify-center gap-4 p-6 text-center">
	<p class="text-sm font-semibold text-brand-700">Erro {page.status}</p>
	<h1 class="text-2xl font-semibold">
		{page.status === 404 ? 'Não encontramos esta página.' : 'Algo deu errado.'}
	</h1>
	{#if page.status !== 404}
		<p class="text-slate-600">{page.error?.message}</p>
	{/if}
	<a href="/pacientes" class="btn-primary">Ir para pacientes</a>
</main>
