<script lang="ts">
	import { page as currentPage } from '$app/state';

	let { page, pageSize, total, label = 'itens' }: { page: number; pageSize: number; total: number; label?: string } =
		$props();

	const pages = $derived(Math.max(1, Math.ceil(total / pageSize)));

	function hrefFor(target: number) {
		const params = new URLSearchParams(currentPage.url.search);
		if (target <= 1) params.delete('pagina');
		else params.set('pagina', String(target));
		const query = params.toString();
		return query ? `?${query}` : currentPage.url.pathname;
	}
</script>

{#if pages > 1}
	<nav class="flex items-center justify-between gap-2 pt-2 text-sm" aria-label="Paginação">
		{#if page > 1}
			<a class="btn-secondary" href={hrefFor(page - 1)} rel="prev">← Anterior</a>
		{:else}
			<span></span>
		{/if}
		<span class="text-slate-600">Página {page} de {pages} · {total} {label}</span>
		{#if page < pages}
			<a class="btn-secondary" href={hrefFor(page + 1)} rel="next">Próxima →</a>
		{:else}
			<span></span>
		{/if}
	</nav>
{/if}
