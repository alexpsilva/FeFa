<script lang="ts">
	import EncounterForm from '#lib/components/EncounterForm.svelte';
	import PrescriptionSection from '#lib/components/PrescriptionSection.svelte';

	let { data, form } = $props();
	const href = $derived(`/pacientes/${data.patient.id}`);
</script>

<svelte:head><title>Alterar prescrição · {data.patient.name} · FeFa</title></svelte:head>

<div class="space-y-4">
	<a {href} class="text-sm font-medium text-brand-700 hover:underline">← {data.patient.name}</a>
	<h1 class="text-2xl font-semibold">Alterar prescrição</h1>
	<div class="card p-4 sm:p-6">
		{#key form}
			<EncounterForm
				values={form?.values ?? { occurredOn: data.today, note: '' }}
				errors={form?.errors ?? {}}
				submitLabel="Salvar prescrição"
				cancelHref={href}
				withNote={false}
				dateLabel="Data da alteração"
			>
				{#snippet prescription()}
					<PrescriptionSection
						standalone
						items={data.prescription.items}
						values={form?.prescription ?? data.prescription.values}
						errors={form?.errors ?? {}}
						prescriptionError={form?.prescriptionError}
					/>
				{/snippet}
			</EncounterForm>
		{/key}
	</div>
</div>
