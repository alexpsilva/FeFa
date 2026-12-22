<script lang="ts">
	import type { FlashMessage } from '#lib/server/flash.ts';

	/** How long a message stays on screen (Alex, 2026-12-21). It can also be closed sooner. */
	const VISIBLE_MS = 10_000;

	let { flash }: { flash: FlashMessage | null } = $props();
	let hidden = $state(false);

	$effect(() => {
		// A new message shows again even if the previous one was closed, for its own 10 seconds
		if (!flash) return;
		hidden = false;
		const timer = setTimeout(() => (hidden = true), VISIBLE_MS);
		return () => clearTimeout(timer);
	});
</script>

{#if flash && !hidden}
	{@const error = flash.kind === 'error'}
	<div
		role={error ? 'alert' : 'status'}
		data-testid="flash"
		class={[
			'mb-4 flex items-start justify-between gap-3 rounded-lg border px-4 py-3 text-sm',
			error ? 'border-red-300 bg-red-50 text-red-900' : 'border-emerald-200 bg-emerald-50 text-emerald-900'
		]}
	>
		<span>{flash.message}</span>
		<button
			type="button"
			class={['-my-1 rounded px-2', error ? 'text-red-700 hover:bg-red-100' : 'text-emerald-700 hover:bg-emerald-100']}
			aria-label="Fechar"
			onclick={() => (hidden = true)}>×</button
		>
	</div>
{/if}
