<script lang="ts">
	import { enhance } from '$app/forms';
	import { SHEETS } from '#lib/dataImport.ts';
	import { formatDateTime } from '#lib/format.ts';

	let { data, form } = $props();
	const user = $derived(data.user);
	const inSetup = $derived(user.startedAt === null);
	const preview = $derived(form && 'preview' in form ? form.preview : null);
	const fileError = $derived(form && 'fileError' in form ? form.fileError : null);
	let sending = $state(false);

	const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
	const where = (issue: { source: string; line: number | null }) => (issue.line ? `${issue.source}, linha ${issue.line}` : issue.source);
</script>

<svelte:head><title>Importar dados · {user.name} · FeFa</title></svelte:head>

<div class="space-y-4">
	<a href={`/usuarios/${user.id}`} class="text-sm font-medium text-brand-700 hover:underline">← {user.name}</a>
	<h1 class="text-2xl font-semibold">Importar dados de consultório</h1>

	{#if !inSetup}
		<p role="alert" class="rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900" data-testid="import-closed">
			O consultório de {user.name} já foi iniciado em {formatDateTime(user.startedAt!)}. Depois de iniciar, não é mais possível importar
			dados.
		</p>
	{:else}
		<section class="card space-y-3 p-4 text-sm sm:p-6" aria-labelledby="how-title">
			<h2 id="how-title" class="font-semibold">Como funciona</h2>
			<ol class="list-decimal space-y-1 pl-5 text-slate-700">
				<li>
					Baixe o <a class="font-medium text-brand-700 underline" href="/usuarios/modelo-importacao" data-sveltekit-reload>modelo em Excel</a>,
					preencha as abas Pacientes, Consultas e Medicacoes e apague as linhas de exemplo. Também vale CSV, um arquivo por aba
					(pacientes.csv, consultas.csv, medicacoes.csv).
				</li>
				<li>Escolha o arquivo e clique em Conferir. Nada é gravado: o FeFa mostra o que vai entrar e os problemas linha a linha.</li>
				<li>Sem erros, clique em Importar. Entra tudo ou nada; não dá para desfazer depois.</li>
			</ol>
			<p class="text-slate-600">
				Os dados entram em {user.name}, nunca em outro médico. O arquivo não fica guardado no FeFa. Até 4 MB por importação; para mais,
				divida os pacientes em vários arquivos (consultas e medicações podem usar códigos de pacientes de uma importação anterior).
			</p>
			<details>
				<summary class="cursor-pointer font-medium text-brand-700">Colunas de cada aba</summary>
				<div class="mt-2 space-y-3">
					{#each SHEETS as sheet (sheet.key)}
						<div>
							<h3 class="font-medium">{sheet.title}</h3>
							<ul class="mt-1 space-y-0.5 text-slate-700">
								{#each Object.values(sheet.columns) as column (column.title)}
									<li>
										<code class="rounded bg-slate-100 px-1">{column.title}</code>{column.required ? ' (obrigatória)' : ''}: {column.help}
									</li>
								{/each}
							</ul>
						</div>
					{/each}
				</div>
			</details>
		</section>

		<form
			method="POST"
			action="?/preview"
			enctype="multipart/form-data"
			class="card space-y-3 p-4 sm:p-6"
			use:enhance={() => {
				sending = true;
				// The chosen file stays in the field, so Importar sends the same file that was checked
				return async ({ update }) => {
					await update({ reset: false });
					sending = false;
				};
			}}
		>
			<div>
				<label class="label" for="files">Arquivo (.xlsx, ou até 3 arquivos .csv)</label>
				<input class="field" id="files" name="files" type="file" multiple accept=".xlsx,.csv,.txt" required />
			</div>
			{#if fileError}
				<p role="alert" class="rounded-lg border border-red-200 bg-red-50 p-3 text-red-800" data-testid="import-error">{fileError}</p>
			{/if}
			<button class="btn-secondary" type="submit" disabled={sending}>{sending ? 'Conferindo…' : 'Conferir'}</button>

			{#if preview}
				<div class="space-y-3 border-t border-slate-200 pt-3 text-sm" data-testid="import-preview">
					<p class="text-slate-600">{preview.fileNames.join(', ')}</p>
					<ul class="grid gap-2 sm:grid-cols-3">
						<li class="rounded-lg bg-slate-50 p-3"><strong class="block text-lg">{preview.counts.patients}</strong> pacientes</li>
						<li class="rounded-lg bg-slate-50 p-3"><strong class="block text-lg">{preview.counts.encounters}</strong> consultas</li>
						<li class="rounded-lg bg-slate-50 p-3"><strong class="block text-lg">{preview.counts.prescriptionItems}</strong> medicações</li>
					</ul>
					{#if preview.counts.prescriptionChanges > 0}
						<p>
							Também {preview.counts.prescriptionChanges === 1 ? 'entra' : 'entram'}
							{plural(preview.counts.prescriptionChanges, '“Alteração de prescrição”', '“Alterações de prescrição”')}, para medicações
							que começam ou são suspensas num dia sem consulta.
						</p>
					{/if}
					{#if preview.counts.possibleDuplicates > 0}
						<p data-testid="import-duplicates">
							{plural(preview.counts.possibleDuplicates, 'paciente tem', 'pacientes têm')} CPF repetido e {preview.counts.possibleDuplicates === 1
								? 'entra marcado'
								: 'entram marcados'} como possível duplicado.
						</p>
					{/if}
					{#if preview.newMedications.length > 0}
						<details>
							<summary class="cursor-pointer">
								{plural(preview.newMedications.length, 'medicamento não está', 'medicamentos não estão')} no catálogo e {preview.newMedications.length === 1
									? 'será cadastrado'
									: 'serão cadastrados'} só para {user.name}
							</summary>
							<ul class="mt-1 list-disc pl-5 text-slate-700">
								{#each preview.newMedications.slice(0, 50) as name (name)}<li>{name}</li>{/each}
								{#if preview.newMedications.length > 50}<li>e mais {preview.newMedications.length - 50}</li>{/if}
							</ul>
						</details>
					{/if}

					{#if preview.errorCount > 0}
						<div class="rounded-lg border border-red-200 bg-red-50 p-3 text-red-900" role="alert" data-testid="import-errors">
							<p class="font-medium">
								{plural(preview.errorCount, 'erro impede', 'erros impedem')} a importação. Corrija o arquivo e confira de novo.
							</p>
							<ul class="mt-2 space-y-1">
								{#each preview.errors as issue, i (i)}<li><span class="font-medium">{where(issue)}:</span> {issue.message}</li>{/each}
								{#if preview.errorCount > preview.errors.length}<li>e mais {preview.errorCount - preview.errors.length}</li>{/if}
							</ul>
						</div>
					{/if}
					{#if preview.warningCount > 0}
						<details class="rounded-lg border border-amber-300 bg-amber-50 p-3 text-amber-900" data-testid="import-warnings" open={preview.warningCount <= 10}>
							<summary class="cursor-pointer font-medium">{plural(preview.warningCount, 'aviso', 'avisos')} (não impedem a importação)</summary>
							<ul class="mt-2 space-y-1">
								{#each preview.warnings as issue, i (i)}<li><span class="font-medium">{where(issue)}:</span> {issue.message}</li>{/each}
								{#if preview.warningCount > preview.warnings.length}<li>e mais {preview.warningCount - preview.warnings.length}</li>{/if}
							</ul>
						</details>
					{/if}

					{#if preview.errorCount === 0}
						<input type="hidden" name="sha256" value={preview.sha256} />
						<button class="btn-primary" type="submit" formaction="?/commit" disabled={sending} data-testid="import-commit">
							Importar {plural(preview.counts.patients, 'paciente', 'pacientes')} para {user.name}
						</button>
						<p class="text-slate-600">Entra tudo de uma vez. Não dá para desfazer.</p>
					{/if}
				</div>
			{/if}
		</form>
	{/if}

	{#if data.imports.length}
		<section class="card p-4 text-sm sm:p-6" aria-labelledby="imports-title">
			<h2 id="imports-title" class="font-semibold">Importações feitas</h2>
			<ul class="mt-2 space-y-2" data-testid="import-list">
				{#each data.imports as batch (batch.id)}
					<li>
						<span class="text-slate-900">{batch.fileName}: {batch.patients} pacientes, {batch.encounters} consultas e alterações, {batch.prescriptionItems} medicações</span>
						<span class="block text-slate-500">{formatDateTime(batch.createdAt)} · {batch.adminName}</span>
					</li>
				{/each}
			</ul>
		</section>
	{/if}
</div>
