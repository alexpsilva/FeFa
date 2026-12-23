<script lang="ts">
	import { enhance } from '$app/forms';
	import FieldError from '#lib/components/FieldError.svelte';
	import UnsavedChangesGuard from '#lib/components/UnsavedChangesGuard.svelte';
	import { UFS } from '#lib/doctorProfile.ts';

	let { data, form } = $props();
	const values = $derived(form?.values ?? data.profile);
	const errors = $derived<Record<string, string>>(form && 'errors' in form && form.errors ? form.errors : {});
	let dirty = $state(false);
	let saving = $state(false);
</script>

<svelte:head><title>Meus dados · FeFa</title></svelte:head>

<UnsavedChangesGuard dirty={dirty && !data.firstTime} />

<div class="space-y-4">
	<h1 class="text-2xl font-semibold">{data.firstTime ? 'Antes de começar' : 'Meus dados'}</h1>
	<p class="text-sm text-slate-600" data-testid="profile-intro">
		{#if data.firstTime}
			Preencha seus dados profissionais para usar o FeFa. A lei pede o CRM e o endereço do consultório na receita, e eles saem
			na receita impressa quando você não usa um modelo próprio.
		{:else}
			Estes dados saem na receita impressa quando você não usa um modelo próprio. Receitas já geradas não mudam.
		{/if}
	</p>

	<div class="card p-4 sm:p-6">
		{#key form}
			<form
				method="POST"
				class="space-y-5"
				novalidate
				oninput={() => (dirty = true)}
				use:enhance={() => {
					saving = true;
					return async ({ update }) => {
						saving = false;
						dirty = false;
						await update({ reset: false });
					};
				}}
			>
				{#if Object.keys(errors).length}
					<p role="alert" class="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-800">
						Não foi possível salvar. Corrija os campos destacados.
					</p>
				{/if}

				<div class="grid gap-5 sm:grid-cols-[1fr_10rem]">
					<div>
						<label class="label" for="crmNumber">Número do CRM <span class="text-red-700">*</span></label>
						<input
							class="field"
							id="crmNumber"
							name="crmNumber"
							inputmode="numeric"
							autocomplete="off"
							maxlength="14"
							required
							value={values.crmNumber}
							aria-invalid={!!errors.crmNumber}
							aria-describedby={errors.crmNumber ? 'crmNumber-error' : undefined}
						/>
						<FieldError id="crmNumber-error" message={errors.crmNumber} />
					</div>
					<div>
						<label class="label" for="crmUf">Estado do CRM <span class="text-red-700">*</span></label>
						<select
							class="field"
							id="crmUf"
							name="crmUf"
							required
							aria-invalid={!!errors.crmUf}
							aria-describedby={errors.crmUf ? 'crmUf-error' : undefined}
						>
							<option value="" selected={!values.crmUf}>Escolha</option>
							{#each UFS as uf (uf)}
								<option value={uf} selected={values.crmUf === uf}>{uf}</option>
							{/each}
						</select>
						<FieldError id="crmUf-error" message={errors.crmUf} />
					</div>
				</div>

				<div>
					<label class="label" for="officeAddress">Endereço do consultório <span class="text-red-700">*</span></label>
					<textarea
						class="field min-h-20"
						id="officeAddress"
						name="officeAddress"
						rows="2"
						maxlength="500"
						required
						aria-invalid={!!errors.officeAddress}
						aria-describedby={errors.officeAddress ? 'officeAddress-error' : 'officeAddress-hint'}>{values.officeAddress}</textarea
					>
					<p id="officeAddress-hint" class="mt-1 text-sm text-slate-500">Rua, número, complemento, bairro, cidade e estado.</p>
					<FieldError id="officeAddress-error" message={errors.officeAddress} />
				</div>

				<div>
					<label class="label" for="phone">Telefone do consultório</label>
					<input
						class="field sm:max-w-xs"
						id="phone"
						name="phone"
						type="tel"
						inputmode="tel"
						autocomplete="off"
						value={values.phone}
						aria-invalid={!!errors.phone}
						aria-describedby={errors.phone ? 'phone-error' : 'phone-hint'}
					/>
					<p id="phone-hint" class="mt-1 text-sm text-slate-500">Opcional.</p>
					<FieldError id="phone-error" message={errors.phone} />
				</div>

				{#if data.canWrite}
					<div class="flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">
						{#if !data.firstTime}<a class="btn-secondary" href="/pacientes">Cancelar</a>{/if}
						<button class="btn-primary" type="submit" disabled={saving}>
							{saving ? 'Salvando…' : data.firstTime ? 'Salvar e começar' : 'Salvar dados'}
						</button>
					</div>
				{/if}
			</form>
		{/key}
	</div>
</div>
