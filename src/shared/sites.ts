import { loadSettings } from "./settings";

const scriptId = (origin: string) => `kc-${origin}`;

/**
 * Makes our registered content scripts match the schools the user added
 * and granted access to. Idempotent: safe from the popup, on startup, and
 * whenever permissions change in the browser's own settings.
 */
export async function syncSites(): Promise<void> {
	const { extraOrigins } = await loadSettings();
	const registered = await chrome.scripting.getRegisteredContentScripts();
	const have = new Set(registered.map((r) => r.id));
	const want = new Set<string>();
	for (const origin of extraOrigins) {
		if (!(await chrome.permissions.contains({ origins: [`${origin}/*`] }))) continue;
		want.add(scriptId(origin));
		if (have.has(scriptId(origin))) continue;
		await chrome.scripting.registerContentScripts([
			{ id: scriptId(origin), matches: [`${origin}/*`], js: ["content.js"], runAt: "document_start", allFrames: true, persistAcrossSessions: true },
		]);
	}
	const stale = [...have].filter((id) => id.startsWith("kc-") && !want.has(id));
	if (stale.length) await chrome.scripting.unregisterContentScripts({ ids: stale });
}
