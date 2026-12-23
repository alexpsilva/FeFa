<script lang="ts">
	import UserActivity from '#lib/components/UserActivity.svelte';
	import PasswordAccess from '#lib/components/PasswordAccess.svelte';
	import UserForm from '#lib/components/UserForm.svelte';
	import { formatCrm } from '#lib/doctorProfile.ts';
	import { formatDateTime, formatPhone } from '#lib/format.ts';
	import { ROLE_LABEL } from '#lib/userLabels.ts';

	let { data, form } = $props();
	const user = $derived(data.user);
	const isDoctor = $derived(user.role === 'doctor');
	const isTest = $derived(user.testExpiresAt !== null);
	const inSetup = $derived(isDoctor && user.startedAt === null);
	// "Entrar como" only once a test doctor's practice was started; until then, look only
	const canEnter = $derived(isTest && !inSetup);
	const formErrors = $derived(form && 'errors' in form && form.errors ? form.errors : {});
	const passwordLink = $derived(form && 'passwordLink' in form ? form.passwordLink : null);
	const passwordLinkExpiresAt = $derived(form && 'passwordLinkExpiresAt' in form ? form.passwordLinkExpiresAt : null);
	const formValues = $derived(form && 'values' in form && form.values ? form.values : { name: user.name, email: user.email ?? '' });
</script>

<svelte:head><title>{user.name} · Usuários · FeFa</title></svelte:head>

<div class="space-y-4">
	<a href="/usuarios" class="text-sm font-medium text-brand-700 hover:underline">← Usuários</a>
	<div class="flex flex-wrap items-center justify-between gap-3">
		<div class="min-w-0">
			<h1 class="truncate text-2xl font-semibold">{user.name}</h1>
			<p class="text-sm text-slate-600">
				{#if isTest}
					Médico de teste · apagado em {formatDateTime(user.testExpiresAt!)}
				{:else}
					{ROLE_LABEL[user.role]} · <span data-testid="user-status">{user.active ? 'Ativo' : 'Desativado'}</span>
				{/if}
				{#if inSetup}· <span class="font-medium text-amber-800" data-testid="setup-status">Em configuração</span>{/if}
			</p>
		</div>
		{#if isDoctor}
			<form method="POST" action="?/viewAs">
				<button class={canEnter ? 'btn-primary' : 'btn-secondary'} type="submit">{canEnter ? 'Entrar como' : 'Ver como'} {user.name}</button>
			</form>
		{/if}
	</div>

	{#if form && 'accessError' in form}
		<p role="alert" class="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-800">{form.accessError}</p>
	{/if}

	{#if inSetup}
		<section class="card space-y-3 border-amber-300 p-4 text-sm sm:p-6" aria-labelledby="setup-title" data-testid="setup-section">
			<h2 id="setup-title" class="font-semibold">Configuração do consultório</h2>
			<p class="text-slate-700">
				{isTest
					? 'Enquanto o consultório está em configuração, dá para importar dados e conferir com “Ver como”, mas não usar “Entrar como”.'
					: `Enquanto o consultório está em configuração, dá para importar dados e conferir com “Ver como”. ${user.name} ainda não consegue entrar no FeFa.`}
			</p>
			<a class="btn-secondary inline-block" href={`/usuarios/${user.id}/importar`}>Importar dados</a>
			{#if data.imports.length}
				<p class="text-slate-600">
					{data.imports.length === 1 ? '1 importação feita' : `${data.imports.length} importações feitas`}, com
					{data.imports.reduce((s, b) => s + b.patients, 0)} pacientes no total.
				</p>
			{/if}
			<div class="border-t border-slate-200 pt-3">
				<h3 class="font-medium">Iniciar consultório</h3>
				<p class="mt-1 text-slate-600">
					{isTest ? 'Libera o “Entrar como”.' : `${user.name} passa a poder entrar no FeFa.`} Depois disso não é mais possível importar
					dados, e não dá para voltar atrás.
				</p>
				<details class="group mt-3">
					<summary class="btn-primary cursor-pointer list-none group-open:hidden [&::-webkit-details-marker]:hidden">Iniciar consultório</summary>
					<form method="POST" action="?/start" class="mt-3 flex flex-col gap-3 sm:flex-row">
						<button class="btn-primary" type="submit">Confirmar: iniciar o consultório</button>
						<button class="btn-secondary" type="button" onclick={(e) => e.currentTarget.closest('details')?.removeAttribute('open')}>
							Cancelar
						</button>
					</form>
				</details>
			</div>
		</section>
	{:else if isDoctor && data.imports.length}
		<p class="text-sm text-slate-600">
			Consultório iniciado em {formatDateTime(user.startedAt!)}, com {data.imports.reduce((s, b) => s + b.patients, 0)} pacientes importados.
			<a class="text-brand-700 underline" href={`/usuarios/${user.id}/importar`}>Ver importações</a>
		</p>
	{/if}

	{#if isDoctor}
		<section class="card p-4 text-sm sm:p-6" aria-labelledby="professional-title" data-testid="professional-data">
			<h2 id="professional-title" class="font-semibold">Dados profissionais</h2>
			{#if user.crmNumber && user.crmUf && user.officeAddress}
				<dl class="mt-2 grid gap-x-4 gap-y-1 sm:grid-cols-[auto_1fr]">
					<dt class="text-slate-500">CRM</dt>
					<dd>{formatCrm(user.crmUf, user.crmNumber)}</dd>
					<dt class="text-slate-500">Consultório</dt>
					<dd class="whitespace-pre-line">{user.officeAddress}</dd>
					<dt class="text-slate-500">Telefone</dt>
					<dd>{user.phone ? formatPhone(user.phone) : 'Não informado'}</dd>
				</dl>
			{:else}
				<p class="mt-1 text-slate-600">
					Ainda não preenchidos. {isTest
						? 'Ao entrar como este médico de teste, o FeFa pede esses dados antes de qualquer outra tela.'
						: 'O usuário preenche no primeiro acesso, antes de usar o FeFa.'}
				</p>
			{/if}
			<p class="mt-2 text-slate-500">
				{isTest ? 'Para alterar, entre como este médico de teste e abra Meus dados.' : 'Só o próprio usuário altera estes dados, em Meus dados.'}
				Eles saem na receita impressa sem modelo.
			</p>
		</section>
	{/if}

	{#if isTest}
		<section class="card border-red-200 p-4 sm:p-6" aria-labelledby="delete-test-title">
			<h2 id="delete-test-title" class="font-semibold text-red-800">Excluir agora</h2>
			<p class="mt-1 text-sm text-slate-600">
				Apaga de vez este médico de teste e tudo o que foi criado com ele: pacientes, consultas, prescrições e histórico. Não dá para
				desfazer.
			</p>
			<details class="group mt-3">
				<summary class="btn-danger cursor-pointer list-none group-open:hidden [&::-webkit-details-marker]:hidden">Excluir agora</summary>
				<form method="POST" action="?/deleteTest" class="mt-3 flex flex-col gap-3 sm:flex-row">
					<button class="btn-danger" type="submit">Confirmar exclusão definitiva</button>
					<button class="btn-secondary" type="button" onclick={(e) => e.currentTarget.closest('details')?.removeAttribute('open')}>
						Cancelar
					</button>
				</form>
			</details>
		</section>
	{:else if isDoctor}
		<section class="card p-4 sm:p-6" aria-labelledby="data-title">
			<h2 id="data-title" class="mb-3 font-semibold">Cadastro</h2>
			{#key form}
				<UserForm action="?/save" values={formValues} errors={formErrors} submitLabel="Salvar cadastro" cancelHref="/usuarios" />
			{/key}
		</section>

		<PasswordAccess
			passwordSetAt={user.passwordSetAt}
			canGetLink={data.canGetPasswordLink}
			isSelf={data.isSelf}
			hours={data.passwordLinkHours}
			link={passwordLink}
			linkExpiresAt={passwordLinkExpiresAt}
		/>

		<section class={['card p-4 sm:p-6', user.active ? 'border-red-200' : '']} aria-labelledby="access-control-title">
			<h2 id="access-control-title" class={['font-semibold', user.active ? 'text-red-800' : '']}>
				{user.active ? 'Desativar acesso' : 'Reativar acesso'}
			</h2>
			{#if user.active}
				<p class="mt-1 text-sm text-slate-600">
					O usuário sai do FeFa na hora e não consegue mais entrar. Pacientes, consultas e prescrições ficam guardados, e voltam a
					aparecer se o acesso for reativado.
				</p>
				<details class="group mt-3">
					<summary class="btn-danger cursor-pointer list-none group-open:hidden [&::-webkit-details-marker]:hidden">Desativar acesso</summary>
					<form method="POST" action="?/deactivate" class="mt-3 flex flex-col gap-3 sm:flex-row">
						<button class="btn-danger" type="submit">Confirmar desativação</button>
						<button class="btn-secondary" type="button" onclick={(e) => e.currentTarget.closest('details')?.removeAttribute('open')}>
							Cancelar
						</button>
					</form>
				</details>
			{:else}
				<p class="mt-1 text-sm text-slate-600">O usuário volta a entrar, com o Google ou com a senha, e encontra os dados como estavam.</p>
				<form method="POST" action="?/activate" class="mt-3">
					<button class="btn-primary" type="submit">Reativar acesso</button>
				</form>
			{/if}
		</section>
	{:else}
		<section class="card p-4 text-sm text-slate-600 sm:p-6">
			<p><span class="font-medium text-slate-900">E-mail:</span> {user.email}</p>
			<p class="mt-2">Contas de admin só podem ser criadas ou alteradas direto no banco de dados.</p>
		</section>
		{#if data.isSelf}
			<PasswordAccess
				passwordSetAt={user.passwordSetAt}
				canGetLink={data.canGetPasswordLink}
				isSelf={true}
				hours={data.passwordLinkHours}
				link={passwordLink}
				linkExpiresAt={passwordLinkExpiresAt}
			/>
		{/if}
	{/if}

	<UserActivity history={data.history} />
</div>
