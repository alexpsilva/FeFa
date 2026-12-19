<script lang="ts">
	import UserForm from '#lib/components/UserForm.svelte';

	let { form } = $props();
</script>

<svelte:head><title>Novo usuário · FeFa</title></svelte:head>

<div class="space-y-4">
	<a href="/usuarios" class="text-sm font-medium text-brand-700 hover:underline">← Usuários</a>
	<h1 class="text-2xl font-semibold">Novo usuário</h1>
	<p class="text-sm text-slate-600">Por enquanto todo usuário novo tem o perfil Médico.</p>

	<div class="card p-4 sm:p-6">
		{#key form}
			<UserForm values={form?.values ?? { name: '', email: '' }} errors={form?.errors ?? {}} submitLabel="Cadastrar usuário" cancelHref="/usuarios" />
		{/key}
	</div>
</div>
