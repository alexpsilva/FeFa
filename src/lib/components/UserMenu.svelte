<script lang="ts">
	// The signed-in user's name at the top right opens this menu: settings pages first (today
	// "Modelo de receita"; new settings join the list), then "Sair". It is a <details> element, so
	// it opens and closes without JavaScript too; with it, a click outside, Escape or a page change
	// closes it.
	import { afterNavigate } from '$app/navigation';

	let {
		name,
		email = null,
		links = [],
		signOut = true
	}: {
		name: string;
		email?: string | null;
		links?: { href: string; label: string }[];
		/** False where signing out makes no sense (inside "Ver como" / "Entrar como"). */
		signOut?: boolean;
	} = $props();

	let menu = $state<HTMLDetailsElement>();

	const close = () => {
		if (menu?.open) menu.open = false;
	};

	afterNavigate(close);

	function outside(event: PointerEvent) {
		if (menu?.open && !menu.contains(event.target as Node)) close();
	}

	function escape(event: KeyboardEvent) {
		if (event.key === 'Escape' && menu?.open) {
			close();
			menu.querySelector('summary')?.focus();
		}
	}
</script>

<svelte:document onpointerdown={outside} onkeydown={escape} />

<details bind:this={menu} class="relative min-w-0" data-testid="user-menu">
	<summary
		class="flex min-h-9 cursor-pointer list-none items-center gap-1 rounded-lg px-2 py-1 text-sm text-slate-700 select-none hover:bg-slate-100 focus-visible:ring-2 focus-visible:ring-brand-600 focus-visible:outline-none [&::-webkit-details-marker]:hidden"
		title={email ?? undefined}
	>
		<span class="max-w-[11rem] truncate sm:max-w-[16rem]">{name}</span>
		<svg class="size-4 shrink-0 text-slate-500 transition-transform [details[open]_&]:rotate-180" viewBox="0 0 20 20" fill="currentColor" aria-hidden="true">
			<path fill-rule="evenodd" d="M5.22 8.22a.75.75 0 0 1 1.06 0L10 11.94l3.72-3.72a.75.75 0 1 1 1.06 1.06l-4.25 4.25a.75.75 0 0 1-1.06 0L5.22 9.28a.75.75 0 0 1 0-1.06Z" clip-rule="evenodd" />
		</svg>
	</summary>
	<div class="absolute right-0 top-full z-30 mt-1 w-56 overflow-hidden rounded-lg border border-slate-200 bg-white py-1 text-sm shadow-lg">
		{#if email}
			<p class="truncate border-b border-slate-100 px-3 pt-1 pb-2 text-xs text-slate-500">{email}</p>
		{/if}
		{#each links as link (link.href)}
			<a href={link.href} class="flex min-h-10 items-center px-3 text-slate-800 hover:bg-slate-50 focus-visible:bg-slate-50 focus-visible:outline-none"
				>{link.label}</a
			>
		{/each}
		{#if signOut}
			<form method="POST" action="/logout" class={links.length > 0 ? 'mt-1 border-t border-slate-100 pt-1' : undefined}>
				<button
					type="submit"
					class="flex min-h-10 w-full items-center px-3 text-left text-slate-800 hover:bg-slate-50 focus-visible:bg-slate-50 focus-visible:outline-none"
					>Sair</button
				>
			</form>
		{/if}
	</div>
</details>
