<script lang="ts">
	import { onMount } from 'svelte';
	import { enhance } from '$app/forms';

	let { data, form } = $props();

	let googleForm: HTMLFormElement | undefined = $state();
	let credential = $state('');
	let buttonEl: HTMLDivElement | undefined = $state();
	let googleUnavailable = $state(false);

	type GoogleId = {
		initialize(options: { client_id: string; callback: (r: { credential: string }) => void }): void;
		renderButton(el: HTMLElement, options: Record<string, unknown>): void;
	};

	onMount(() => {
		if (!data.googleClientId) return;
		const script = document.createElement('script');
		script.src = 'https://accounts.google.com/gsi/client';
		script.async = true;
		script.onload = () => {
			const id = (window as unknown as { google?: { accounts: { id: GoogleId } } }).google?.accounts.id;
			if (!id || !buttonEl) return;
			id.initialize({
				client_id: data.googleClientId,
				callback: (response) => {
					credential = response.credential;
					// Wait for the hidden field to update before submitting
					queueMicrotask(() => googleForm?.requestSubmit());
				}
			});
			id.renderButton(buttonEl, { theme: 'outline', size: 'large', text: 'signin_with', locale: 'pt-BR' });
		};
		script.onerror = () => (googleUnavailable = true);
		document.head.appendChild(script);
	});
</script>

<svelte:head><title>Entrar · FeFa</title></svelte:head>

<main class="flex min-h-dvh items-center justify-center p-4">
	<div class="card w-full max-w-sm space-y-6 p-6 sm:p-8">
		<div class="space-y-1 text-center">
			<p class="text-3xl font-bold tracking-tight text-brand-700">FeFa</p>
			<h1 class="text-slate-600">Prontuário dos seus pacientes</h1>
		</div>

		{#if form?.error}
			<p role="alert" class="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-800">{form.error}</p>
		{/if}

		{#if data.googleClientId}
			<form method="POST" action="?/google" bind:this={googleForm} use:enhance>
				<input type="hidden" name="credential" value={credential} />
				<input type="hidden" name="next" value={data.next} />
			</form>
			<div class="flex justify-center" bind:this={buttonEl}></div>
			{#if googleUnavailable}
				<p class="text-center text-sm text-red-700">Não foi possível carregar o login do Google. Confira a conexão e recarregue a página.</p>
			{/if}
		{:else}
			<p class="text-center text-sm text-slate-600">O login com Google ainda não foi configurado neste ambiente.</p>
		{/if}
	</div>
</main>
