<script lang="ts">
	// "Baixar PDF" and "Imprimir" for one prescription (the current one, or the one after an
	// encounter). The server makes (or reuses) the PDF and answers with its address; printing loads
	// it in a hidden frame and opens the print dialog. On a phone, or without JavaScript, the PDF
	// opens and is printed from there.
	import { enhance } from '$app/forms';

	let {
		patientId,
		encounterId = null,
		hasOtherDoctors = false,
		hasTemplate,
		hasAddress = true,
		error = null
	}: {
		patientId: string;
		encounterId?: string | null;
		hasOtherDoctors?: boolean;
		hasTemplate: boolean;
		/** False while the patient has no address: the server refuses the export, so say why first. */
		hasAddress?: boolean;
		error?: string | null;
	} = $props();

	let busy = $state(false);
	let message = $state<string | null>(null);
	/** The server refused because the patient has no address (it may have been cleared in another window). */
	let needsAddress = $state(false);

	function print(location: string) {
		const phone = matchMedia('(pointer: coarse)').matches;
		if (phone) {
			window.location.assign(location);
			return;
		}
		document.getElementById('fefa-print-frame')?.remove();
		const frame = document.createElement('iframe');
		frame.id = 'fefa-print-frame';
		frame.title = 'Receita para imprimir';
		frame.style.cssText = 'position:fixed;right:0;bottom:0;width:1px;height:1px;border:0;opacity:0';
		frame.onload = () => {
			try {
				frame.contentWindow?.focus();
				frame.contentWindow?.print();
			} catch {
				window.open(location, '_blank');
			}
		};
		frame.src = location;
		document.body.appendChild(frame);
	}
</script>

<div class="space-y-2">
	{#if !hasTemplate && !encounterId}
		<!-- Without a template the PDF uses the default layout: a blank A4 page with the doctor's name.
		     Said once, on "Prescrição atual", not under every encounter. -->
		<p class="text-sm text-slate-600" data-testid="no-template-hint">
			Sem modelo, a receita sai numa folha A4 em branco com o seu nome, CRM e endereço do consultório.
			<a href="/modelo-receita" class="font-medium text-brand-700 hover:underline">Cadastre seu modelo de receita</a> para usar o seu receituário.
		</p>
	{/if}
	{#if !hasAddress}
		<p class="text-sm text-amber-900" data-testid="needs-address">
			Para gerar a receita, cadastre o endereço do paciente. A lei pede o endereço na receita.
			<a href={`/pacientes/${patientId}/editar`} class="font-medium text-brand-700 hover:underline">Editar dados do paciente</a>
		</p>
	{:else}
	<form
		method="POST"
		action="?/exportar"
		class="flex flex-wrap items-center gap-x-3 gap-y-2"
		data-testid="export-prescription"
		use:enhance={({ submitter }) => {
			busy = true;
			message = null;
			needsAddress = false;
			const mode = submitter?.getAttribute('value');
			return async ({ result, update }) => {
				busy = false;
				if (result.type === 'redirect') {
					if (mode === 'imprimir') print(result.location);
					else window.location.assign(result.location);
					return;
				}
				if (result.type === 'failure') {
					message = (result.data?.exportError as string) ?? 'Não foi possível exportar.';
					needsAddress = result.data?.needsAddress === true;
					return;
				}
				await update();
			};
		}}
	>
		{#if encounterId}<input type="hidden" name="encounterId" value={encounterId} />{/if}
		{#if hasOtherDoctors}
			<label class="flex items-center gap-1.5 text-sm text-slate-700">
				<input type="checkbox" name="incluirOutros" value="1" />
				Incluir medicamentos de outros médicos
			</label>
		{/if}
		<div class="flex gap-2">
			<button class="btn-secondary min-h-9 px-3 py-1 text-sm" type="submit" name="modo" value="baixar" disabled={busy}>Baixar PDF</button>
			<button class="btn-secondary min-h-9 px-3 py-1 text-sm" type="submit" name="modo" value="imprimir" disabled={busy}
				>Imprimir</button
			>
		</div>
		{#if message ?? error}
			<p class="w-full text-sm text-red-700" role="alert">
				{message ?? error}
				{#if needsAddress}
					<a href={`/pacientes/${patientId}/editar`} class="font-medium text-brand-700 hover:underline">Editar dados do paciente</a>
				{/if}
			</p>
		{/if}
	</form>
	{/if}
</div>
