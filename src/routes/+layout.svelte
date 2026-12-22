<script lang="ts">
	import '../app.css';
	import { afterNavigate, beforeNavigate } from '$app/navigation';

	let { children } = $props();

	// Inside the admin's "Ver como" frame only the doctor's own pages belong. Anything else (the
	// Usuários screens, the home page, sign-in) opens in the whole window instead, so the screen
	// never ends up nested inside its own frame (Alex, 2026-12-22).
	const inFrame = () => typeof window !== 'undefined' && window.self !== window.top;
	const belongsInFrame = (routeId: string | null | undefined) => !!routeId?.startsWith('/(app)');

	function openInWindow(url: URL) {
		window.top!.location.href = url.href;
	}

	beforeNavigate(({ to, cancel, willUnload }) => {
		if (!inFrame() || willUnload || !to || to.url.origin !== location.origin) return;
		if (belongsInFrame(to.route.id)) return;
		cancel();
		openInWindow(to.url);
	});

	// Also after a redirect the frame did not ask for (a page that sends an admin to Usuários)
	afterNavigate(({ to }) => {
		if (inFrame() && to && !belongsInFrame(to.route.id)) openInWindow(to.url);
	});
</script>

{@render children()}
