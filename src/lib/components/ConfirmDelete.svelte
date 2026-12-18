<script lang="ts">
	let {
		title,
		description,
		buttonLabel,
		confirmLabel
	}: { title: string; description: string; buttonLabel: string; confirmLabel: string } = $props();
</script>

<section class="card border-red-200 p-4 sm:p-6" aria-labelledby="delete-title">
	<h2 id="delete-title" class="font-semibold text-red-800">{title}</h2>
	<p class="mt-1 text-sm text-slate-600">{description}</p>
	<details class="group mt-3">
		<summary class="btn-danger cursor-pointer list-none group-open:hidden [&::-webkit-details-marker]:hidden">{buttonLabel}</summary>
		<form method="POST" action="?/delete" class="flex flex-col gap-3 sm:flex-row">
			<button class="btn-danger" type="submit">{confirmLabel}</button>
			<button
				class="btn-secondary"
				type="button"
				onclick={(e) => e.currentTarget.closest('details')?.removeAttribute('open')}>Cancelar</button
			>
		</form>
	</details>
</section>
