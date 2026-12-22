<script lang="ts">
	let { data, form } = $props();
</script>

<svelte:head>
	<title>Definir senha · FeFa</title>
	<meta name="robots" content="noindex" />
</svelte:head>

<main class="flex min-h-dvh items-center justify-center p-4">
	<div class="card w-full max-w-sm space-y-6 p-6 sm:p-8">
		<div class="space-y-1 text-center">
			<p class="text-3xl font-bold tracking-tight text-brand-700">FeFa</p>
			<h1 class="text-slate-600">{data.hasPassword ? 'Trocar a senha' : 'Definir a sua senha'}</h1>
		</div>
		<p class="text-sm text-slate-600">
			Olá, {data.name}. Depois de salvar, você entra no FeFa com <span class="font-medium text-slate-900">{data.email}</span> e esta senha.
			{#if data.hasPassword}A senha anterior deixa de funcionar e as sessões abertas são encerradas.{/if}
		</p>

		{#if form?.error}
			<p role="alert" class="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-800">{form.error}</p>
		{/if}

		<form method="POST" class="space-y-4">
			<!-- Lets password managers save the new password with the right account -->
			<input type="email" name="username" value={data.email} autocomplete="username" readonly hidden />
			<div>
				<label class="label" for="new-password">Nova senha</label>
				<input
					class="field"
					id="new-password"
					name="password"
					type="password"
					autocomplete="new-password"
					minlength="12"
					maxlength="128"
					required
					aria-describedby="new-password-hint"
				/>
				<p id="new-password-hint" class="mt-1 text-sm text-slate-500">Pelo menos 12 caracteres. Uma frase comprida é mais fácil de lembrar.</p>
			</div>
			<div>
				<label class="label" for="confirm-password">Repita a nova senha</label>
				<input class="field" id="confirm-password" name="confirmation" type="password" autocomplete="new-password" maxlength="128" required />
			</div>
			<button class="btn-primary w-full" type="submit">Salvar senha</button>
		</form>
	</div>
</main>
