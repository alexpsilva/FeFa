<script lang="ts">
	import { enhance } from '$app/forms';
	import { formatDateTime } from '#lib/format.ts';

	let {
		passwordSetAt,
		canGetLink,
		isSelf,
		hours,
		link = null,
		linkExpiresAt = null
	}: {
		passwordSetAt: Date | null;
		canGetLink: boolean;
		isSelf: boolean;
		hours: number;
		link?: string | null;
		linkExpiresAt?: Date | null;
	} = $props();

	let copied = $state(false);
	async function copy() {
		if (!link) return;
		await navigator.clipboard.writeText(link);
		copied = true;
	}
</script>

<section class="card p-4 sm:p-6" aria-labelledby="password-title">
	<h2 id="password-title" class="font-semibold">Senha</h2>
	<p class="mt-1 text-sm text-slate-600" data-testid="password-status">
		{#if passwordSetAt}
			{isSelf ? 'Você entra' : 'Entra'} com o Google ou com e-mail e senha. Senha definida em {formatDateTime(passwordSetAt)}.
		{:else}
			{isSelf ? 'Você entra' : 'Entra'} só com o Google. Ainda não tem senha.
		{/if}
	</p>

	{#if link}
		<div class="mt-3 space-y-2 rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm" role="status">
			<p class="font-medium text-amber-900">
				Link gerado. Ele aparece só agora: copie e mande para {isSelf ? 'você mesmo' : 'a pessoa'}.
			</p>
			<input class="field font-mono text-xs" readonly value={link} aria-label="Link para definir senha" data-testid="password-link" />
			<div class="flex flex-wrap items-center gap-3">
				<button class="btn-secondary" type="button" onclick={copy}>{copied ? 'Copiado' : 'Copiar link'}</button>
				{#if linkExpiresAt}<span class="text-amber-900">Vale uma vez, até {formatDateTime(linkExpiresAt)}.</span>{/if}
			</div>
		</div>
	{:else if canGetLink}
		<p class="mt-2 text-sm text-slate-600">
			O link vale uma vez, por {hours} horas, para definir a primeira senha ou trocar uma esquecida. Gerar um novo cancela o anterior.
		</p>
		<form method="POST" action="?/passwordLink" use:enhance class="mt-3">
			<button class="btn-secondary" type="submit">{passwordSetAt ? 'Gerar link para trocar a senha' : 'Gerar link para definir senha'}</button>
		</form>
	{/if}
</section>
