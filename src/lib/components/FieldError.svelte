<script lang="ts">
	let { id, message }: { id: string; message?: string } = $props();
</script>

{#if message}
	<p {id} class="mt-1 text-sm text-red-700">{message}</p>
{/if}
