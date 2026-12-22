<script lang="ts">
	// Text field for a medication name with suggestions from the catalog and the doctor's own
	// medications, found by name or, for the catalog, by brand name (shown next to the name; picking
	// it fills in the catalog name). Without JavaScript it is a plain text field: the server matches
	// the typed name or registers it as a new medication for this doctor.
	let {
		name,
		value = '',
		medicationId = '',
		id,
		invalid = false,
		describedBy
	}: { name: string; value?: string; medicationId?: string; id: string; invalid?: boolean; describedBy?: string } =
		$props();

	// svelte-ignore state_referenced_locally
	let text = $state(value);
	// svelte-ignore state_referenced_locally
	let pickedId = $state(medicationId);
	let suggestions: { id: string; name: string; brand: string | null }[] = $state([]);
	let open = $state(false);
	let active = $state(-1);
	let timer: ReturnType<typeof setTimeout> | undefined;
	let request = 0;

	const listId = $derived(`${id}-sugestoes`);
	const trimmed = $derived(text.trim());
	const exact = $derived(suggestions.some((s) => s.name.toLocaleLowerCase('pt-BR') === trimmed.toLocaleLowerCase('pt-BR')));
	/** Options shown: the suggestions, then "register as new" when the text is not one of them. */
	const optionCount = $derived(suggestions.length + (trimmed && !exact ? 1 : 0));

	function search() {
		clearTimeout(timer);
		const q = trimmed;
		if (q.length < 2) {
			suggestions = [];
			return;
		}
		timer = setTimeout(async () => {
			const mine = ++request;
			try {
				const response = await fetch(`/medicamentos?busca=${encodeURIComponent(q)}`, {
					headers: { accept: 'application/json' }
				});
				if (!response.ok || mine !== request) return;
				suggestions = (await response.json()).items;
				active = -1;
			} catch {
				suggestions = [];
			}
		}, 150);
	}

	function choose(index: number) {
		if (index < suggestions.length) {
			text = suggestions[index].name;
			pickedId = suggestions[index].id;
		} else {
			// Keep the typed text: it is saved as a new medication for this doctor
			pickedId = '';
		}
		open = false;
		active = -1;
	}

	function onkeydown(event: KeyboardEvent) {
		if (!open || optionCount === 0) return;
		if (event.key === 'ArrowDown') {
			event.preventDefault();
			active = (active + 1) % optionCount;
		} else if (event.key === 'ArrowUp') {
			event.preventDefault();
			active = (active - 1 + optionCount) % optionCount;
		} else if (event.key === 'Enter' && active >= 0) {
			event.preventDefault();
			choose(active);
		} else if (event.key === 'Escape') {
			open = false;
		}
	}
</script>

<div class="relative">
	<input
		class="field"
		{id}
		{name}
		type="text"
		autocomplete="off"
		role="combobox"
		aria-autocomplete="list"
		aria-expanded={open && optionCount > 0}
		aria-controls={listId}
		aria-activedescendant={active >= 0 ? `${listId}-${active}` : undefined}
		aria-invalid={invalid}
		aria-describedby={describedBy}
		bind:value={text}
		oninput={() => {
			pickedId = '';
			open = true;
			search();
		}}
		onfocus={() => (open = trimmed.length >= 2)}
		onblur={() => setTimeout(() => (open = false), 150)}
		{onkeydown}
	/>
	<input type="hidden" name={name.replace(/\.name$/, '.medicationId')} value={pickedId} />
	{#if open && optionCount > 0}
		<ul
			id={listId}
			role="listbox"
			class="absolute z-10 mt-1 max-h-72 w-full overflow-auto rounded-lg border border-slate-300 bg-white py-1 shadow-lg"
		>
			{#each suggestions as suggestion, i (suggestion.id)}
				<li
					id={`${listId}-${i}`}
					role="option"
					aria-selected={active === i}
					class={['cursor-pointer px-3 py-2 text-sm', active === i ? 'bg-brand-50' : 'hover:bg-slate-50']}
					onmousedown={(e) => {
						e.preventDefault();
						choose(i);
					}}
				>
					{suggestion.name}
					{#if suggestion.brand}<span class="text-slate-500"> ({suggestion.brand})</span>{/if}
				</li>
			{/each}
			{#if trimmed && !exact}
				<li
					id={`${listId}-${suggestions.length}`}
					role="option"
					aria-selected={active === suggestions.length}
					class={[
						'cursor-pointer border-t border-slate-100 px-3 py-2 text-sm font-medium text-brand-700',
						active === suggestions.length ? 'bg-brand-50' : 'hover:bg-slate-50'
					]}
					onmousedown={(e) => {
						e.preventDefault();
						choose(suggestions.length);
					}}
				>
					+ Cadastrar "{trimmed}" como novo medicamento
				</li>
			{/if}
		</ul>
	{/if}
</div>
