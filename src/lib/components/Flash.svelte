<script lang="ts">
	let { message }: { message: string | null } = $props();
	let hidden = $state(false);

	$effect(() => {
		// A new message shows again even if the previous one was closed
		message;
		hidden = false;
	});
</script>

{#if message && !hidden}
	<div
		role="status"
		class="mb-4 flex items-start justify-between gap-3 rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-900"
	>
		<span>{message}</span>
		<button type="button" class="-my-1 rounded px-2 text-emerald-700 hover:bg-emerald-100" aria-label="Fechar" onclick={() => (hidden = true)}>×</button>
	</div>
{/if}
