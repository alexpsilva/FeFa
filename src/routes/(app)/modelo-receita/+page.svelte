<script lang="ts">
	import { untrack } from 'svelte';
	import { enhance } from '$app/forms';
	import { formatDateTime } from '#lib/format.ts';

	let { data, form } = $props();

	type Area = { x: number; y: number; w: number; h: number };
	type Kind = 'medications' | 'patient' | 'date';
	type Areas = Record<Kind, Area | null>;

	const PAGE = { A4: { width: 595.28, height: 841.89 }, A5: { width: 419.53, height: 595.28 } } as const;
	const LABELS: Record<Kind, string> = { medications: 'Medicamentos', patient: 'Paciente', date: 'Data' };
	const MAX_SIDE = 2000;

	// The editor starts from the saved template, or from what was sent when saving was refused;
	// after that it keeps its own state while the doctor marks areas
	const start = untrack(() => {
		const t = data.template;
		const sent = form?.values;
		const areas = (sent?.areas as Areas | undefined) ?? (t?.areas as Areas | undefined);
		return {
			areas: { medications: areas?.medications ?? null, patient: areas?.patient ?? null, date: areas?.date ?? null },
			paper: ((sent?.paper as 'A4' | 'A5' | undefined) ?? t?.paper ?? 'A5') as 'A4' | 'A5',
			fontSize: Number(sent?.fontSize) || t?.fontSize || data.defaultFontSize,
			imageUrl: t ? `/modelo-receita/imagem/${t.id}` : null,
			natural: t ? { width: t.imageWidth, height: t.imageHeight } : null
		};
	});
	let areas = $state<Areas>(start.areas);
	let paper = $state<'A4' | 'A5'>(start.paper);
	let fontSize = $state<number>(start.fontSize);
	let active = $state<Kind>('medications');
	let imageUrl = $state<string | null>(start.imageUrl);
	let natural = $state<{ width: number; height: number } | null>(start.natural);
	let preparing = $state(false);
	let chosenName = $state<string | null>(null);
	let fileInput = $state<HTMLInputElement>();
	let overlay = $state<HTMLDivElement>();
	let drag: { kind: Kind; x0: number; y0: number } | null = null;

	// Same rule as the server: the image keeps its proportions inside the page
	const linesInMedications = $derived.by(() => {
		const a = areas.medications;
		if (!a || !natural) return null;
		const page = PAGE[paper];
		const scale = Math.min(page.width / natural.width, page.height / natural.height);
		return Math.floor((a.h * natural.height * scale) / (fontSize * 1.3));
	});

	function point(e: PointerEvent) {
		const r = overlay!.getBoundingClientRect();
		return {
			x: Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)),
			y: Math.min(1, Math.max(0, (e.clientY - r.top) / r.height))
		};
	}

	function down(e: PointerEvent) {
		if (!data.canWrite) return;
		const p = point(e);
		drag = { kind: active, x0: p.x, y0: p.y };
		overlay!.setPointerCapture(e.pointerId);
		areas[active] = { x: p.x, y: p.y, w: 0, h: 0 };
	}

	function move(e: PointerEvent) {
		if (!drag) return;
		const p = point(e);
		areas[drag.kind] = {
			x: Math.min(drag.x0, p.x),
			y: Math.min(drag.y0, p.y),
			w: Math.abs(p.x - drag.x0),
			h: Math.abs(p.y - drag.y0)
		};
	}

	function up() {
		if (!drag) return;
		const a = areas[drag.kind];
		// A tap or a tiny drag is not an area
		if (a && (a.w < 0.02 || a.h < 0.02)) areas[drag.kind] = null;
		drag = null;
	}

	/** Shrinks a large photo or scan in the browser before it goes up, as a JPEG on white. */
	async function prepare(file: File): Promise<File> {
		const bitmap = await createImageBitmap(file);
		const scale = Math.min(1, MAX_SIDE / Math.max(bitmap.width, bitmap.height));
		const canvas = document.createElement('canvas');
		canvas.width = Math.round(bitmap.width * scale);
		canvas.height = Math.round(bitmap.height * scale);
		const ctx = canvas.getContext('2d')!;
		ctx.fillStyle = '#ffffff';
		ctx.fillRect(0, 0, canvas.width, canvas.height);
		ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
		const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.85));
		if (!blob || blob.size >= file.size) return file;
		return new File([blob], 'modelo.jpg', { type: 'image/jpeg' });
	}

	async function chooseFile() {
		const file = fileInput?.files?.[0];
		if (!file) return;
		chosenName = file.name;
		preparing = true;
		try {
			const ready = await prepare(file).catch(() => file);
			if (ready !== file) {
				const transfer = new DataTransfer();
				transfer.items.add(ready);
				fileInput!.files = transfer.files;
			}
			const url = URL.createObjectURL(ready);
			const img = new Image();
			img.onload = () => {
				natural = { width: img.naturalWidth, height: img.naturalHeight };
			};
			img.src = url;
			imageUrl = url;
		} finally {
			preparing = false;
		}
	}
</script>

<svelte:head><title>Modelo de receita · FeFa</title></svelte:head>

<div class="space-y-6">
	<div>
		<h1 class="text-2xl font-semibold">Modelo de receita</h1>
		<p class="mt-1 text-sm text-slate-600">
			Envie a imagem do seu receituário e marque onde o texto pode entrar. O texto nunca sai das áreas marcadas.
		</p>
		{#if data.template}
			<p class="mt-1 text-xs text-slate-500">Versão {data.template.version}, salva em {formatDateTime(data.template.createdAt)}</p>
		{/if}
	</div>

	{#if form?.error}
		<p class="rounded-lg bg-red-50 p-3 text-sm text-red-800" role="alert">{form.error}</p>
	{/if}

	<form method="POST" enctype="multipart/form-data" class="space-y-5" use:enhance>
		<input type="hidden" name="areas" value={JSON.stringify(areas)} />

		{#if data.canWrite}
			<div class="card space-y-2 p-4">
				<p id="image-title" class="font-medium">{data.template ? 'Trocar a imagem' : 'Imagem do receituário'}</p>
				<!-- The browser's own file button speaks the browser's language: a Portuguese button
				     opens the same (visually hidden) input -->
				<div class="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-2">
					<input
						id="image"
						name="image"
						type="file"
						accept="image/png,image/jpeg"
						aria-labelledby="image-title"
						bind:this={fileInput}
						onchange={chooseFile}
						class="peer sr-only"
					/>
					<label
						for="image"
						class="btn-secondary min-h-9 cursor-pointer px-3 py-1 text-sm peer-focus-visible:ring-2 peer-focus-visible:ring-brand-600 peer-focus-visible:ring-offset-2"
						>Escolher imagem</label
					>
					<span class="min-w-0 truncate text-sm text-slate-600" data-testid="chosen-file">{chosenName ?? 'Nenhuma imagem escolhida'}</span>
				</div>
				<p class="text-xs text-slate-500">PNG ou JPG, até 4 MB. Fotos grandes são reduzidas antes do envio.</p>
				{#if preparing}<p class="text-sm text-slate-600">Preparando a imagem…</p>{/if}
			</div>
		{/if}

		{#if imageUrl}
			<div class="grid gap-5 lg:grid-cols-[minmax(0,1fr)_16rem]">
				<div class="space-y-2">
					{#if data.canWrite}
						<div class="flex flex-wrap gap-2 text-sm" role="group" aria-label="Área que você vai marcar">
							{#each Object.keys(LABELS) as kind (kind)}
								<button
									type="button"
									class={['rounded-full px-3 py-1.5', active === kind ? 'bg-brand-700 text-white' : 'bg-white text-slate-700 ring-1 ring-slate-300']}
									aria-pressed={active === kind}
									onclick={() => (active = kind as Kind)}>{LABELS[kind as Kind]}{kind === 'medications' ? '' : ' (opcional)'}</button
								>
							{/each}
						</div>
						<p class="text-xs text-slate-500">Escolha a área e arraste sobre a imagem para marcá-la. Arraste de novo para refazer.</p>
					{/if}
					<div class="relative mx-auto max-w-xl select-none" data-testid="template-preview">
						<img src={imageUrl} alt="Imagem do receituário" class="block w-full rounded border border-slate-300" draggable="false" />
						<div
							bind:this={overlay}
							class={['absolute inset-0', data.canWrite && 'cursor-crosshair']}
							style="touch-action: none"
							role="presentation"
							onpointerdown={down}
							onpointermove={move}
							onpointerup={up}
							onpointercancel={up}
						>
							{#each Object.entries(areas) as [kind, a] (kind)}
								{#if a}
									<div
										class={[
											'pointer-events-none absolute rounded border-2 border-dashed px-1 text-xs',
											kind === 'medications' ? 'border-sky-600 bg-sky-500/15 text-sky-900' : 'border-emerald-600 bg-emerald-500/15 text-emerald-900'
										]}
										style={`left:${a.x * 100}%;top:${a.y * 100}%;width:${a.w * 100}%;height:${a.h * 100}%`}
									>
										{LABELS[kind as Kind]}
									</div>
								{/if}
							{/each}
						</div>
					</div>
				</div>

				<div class="card h-fit space-y-4 p-4 text-sm">
					<fieldset>
						<legend class="font-medium">Papel</legend>
						<div class="mt-1 flex gap-4">
							{#each ['A4', 'A5'] as size (size)}
								<label class="flex items-center gap-1.5">
									<input type="radio" name="paper" value={size} bind:group={paper} disabled={!data.canWrite} />
									{size}
								</label>
							{/each}
						</div>
					</fieldset>
					<div>
						<label for="fontSize" class="font-medium">Tamanho da letra</label>
						<select id="fontSize" name="fontSize" bind:value={fontSize} class="mt-1 w-full" disabled={!data.canWrite}>
							{#each Array.from({ length: 13 }, (_, i) => i + 8) as size (size)}
								<option value={size}>{size} pt</option>
							{/each}
						</select>
					</div>
					{#if linesInMedications !== null}
						<p class="text-slate-600" data-testid="lines-hint">Cabem cerca de {linesInMedications} linhas na área dos medicamentos.</p>
					{/if}
					<ul class="space-y-1 text-slate-600">
						<li>Medicamentos: {areas.medications ? 'marcada' : 'falta marcar'}</li>
						<li>
							Paciente: {areas.patient ? 'marcada' : 'no topo da lista'}
							{#if areas.patient && data.canWrite}<button type="button" class="ml-1 text-brand-700 underline" onclick={() => (areas.patient = null)}>remover</button>{/if}
						</li>
						<li>
							Data: {areas.date ? 'marcada' : 'no topo da lista'}
							{#if areas.date && data.canWrite}<button type="button" class="ml-1 text-brand-700 underline" onclick={() => (areas.date = null)}>remover</button>{/if}
						</li>
					</ul>
					<p class="text-slate-500" data-testid="patient-area-hint">
						A área do paciente recebe o nome, o endereço e o CPF. Se o endereço não couber nela, ele vai para o topo da lista de
						medicamentos. Confira em Ver exemplo.
					</p>
				</div>
			</div>
		{/if}

		<div class="flex flex-wrap gap-3">
			{#if data.canWrite}
				<button class="btn-primary" type="submit" disabled={preparing}>Salvar modelo</button>
			{/if}
			{#if data.template}
				<a class="btn-secondary" href="/modelo-receita/exemplo" target="_blank" rel="noopener">Ver exemplo em PDF</a>
			{/if}
		</div>
		{#if data.template}
			<p class="text-xs text-slate-500">
				O exemplo usa o modelo salvo. Salvar cria uma nova versão; as receitas já emitidas continuam com o modelo da época.
			</p>
		{/if}
	</form>
</div>
