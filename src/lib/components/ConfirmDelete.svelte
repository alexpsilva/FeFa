<script lang="ts">
	import type { Snippet } from 'svelte';

	let {
		title,
		description,
		buttonLabel,
		confirmLabel,
		warning,
		blocked = false
	}: {
		title: string;
		description: string;
		buttonLabel: string;
		confirmLabel: string;
		/** Shown before the confirmation, for consequences the doctor must see. */
		warning?: Snippet;
		/** The deletion is not possible right now; the warning says why. */
		blocked?: boolean;
	} = $props();
</script>

<section class="card border-red-200 p-4 sm:p-6" aria-labelledby="delete-title">
	<h2 id="delete-title" class="font-semibold text-red-800">{title}</h2>
	<p class="mt-1 text-sm text-slate-600">{description}</p>
	<details class="group mt-3">
		<summary class="btn-danger cursor-pointer list-none group-open:hidden [&::-webkit-details-marker]:hidden">{buttonLabel}</summary>
		{@render warning?.()}
		{#if !blocked}
			<form method="POST" action="?/delete" class="mt-3 flex flex-col gap-3 sm:flex-row">
				<button class="btn-danger" type="submit">{confirmLabel}</button>
				<button
					class="btn-secondary"
					type="button"
					onclick={(e) => e.currentTarget.closest('details')?.removeAttribute('open')}>Cancelar</button
				>
			</form>
		{/if}
	</details>
</section>
