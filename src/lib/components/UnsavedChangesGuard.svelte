<script lang="ts">
	import { beforeNavigate } from '$app/navigation';

	/** Asks before leaving a page with typed text that was not saved. */
	let { dirty }: { dirty: boolean } = $props();
	const message = 'Você tem alterações que não foram salvas. Sair mesmo assim?';

	beforeNavigate((navigation) => {
		if (!dirty) return;
		if (navigation.type === 'leave') {
			// Closing the tab or reloading: the browser shows its own confirmation
			navigation.cancel();
			return;
		}
		if (!confirm(message)) navigation.cancel();
	});
</script>
