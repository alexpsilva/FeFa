<script lang="ts">
	import { formatDateTime } from '#lib/format.ts';

	let { history }: { history: { at: Date | string; actorName: string; text: string }[] } = $props();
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
