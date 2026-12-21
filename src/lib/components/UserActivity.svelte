<script lang="ts">
	import { formatDateTime } from '#lib/format.ts';

	let {
		history,
		accessLog
	}: {
		history: { at: Date | string; actorName: string; text: string }[];
		accessLog: { at: Date | string; adminName: string; method: string; path: string }[];
	} = $props();
</script>

<section class="card p-4 sm:p-6" aria-labelledby="history-title">
	<h2 id="history-title" class="font-semibold">Histórico do cadastro</h2>
	{#if history.length === 0}
		<p class="mt-2 text-sm text-slate-600">Nenhuma mudança registrada pelo FeFa.</p>
	{:else}
		<ul class="mt-2 space-y-2 text-sm" data-testid="user-history">
			{#each history as change, i (i)}
				<li>
					<span class="text-slate-900">{change.text}</span>
					<span class="block text-slate-500">{formatDateTime(change.at)} · {change.actorName}</span>
				</li>
			{/each}
		</ul>
	{/if}
</section>

<section class="card p-4 sm:p-6" aria-labelledby="access-title">
	<h2 id="access-title" class="font-semibold">Acessos do admin aos dados</h2>
	<p class="mt-1 text-sm text-slate-600">Cada página aberta no “Ver como” ou no “Entrar como”, e cada gravação, fica registrada.</p>
	{#if accessLog.length === 0}
		<p class="mt-2 text-sm text-slate-600">Nenhum acesso registrado.</p>
	{:else}
		<ul class="mt-2 space-y-2 text-sm" data-testid="access-log">
			{#each accessLog as access, i (i)}
				<li>
					<span class="break-all text-slate-900">{access.method === 'GET' ? '' : 'Gravação · '}{access.path}</span>
					<span class="block text-slate-500">{formatDateTime(access.at)} · {access.adminName}</span>
				</li>
			{/each}
		</ul>
	{/if}
</section>
