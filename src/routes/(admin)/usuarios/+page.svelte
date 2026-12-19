<script lang="ts">
	import { ROLE_LABEL } from '#lib/userLabels.ts';

	let { data } = $props();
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
						<span class={['rounded-full px-2 py-0.5', user.active ? 'bg-emerald-50 text-emerald-800' : 'bg-red-50 text-red-800']}>
							{user.active ? 'Ativo' : 'Desativado'}
						</span>
					</span>
				</a>
			</li>
		{/each}
	</ul>
</div>
