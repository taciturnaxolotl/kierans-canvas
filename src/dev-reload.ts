/**
 * Dev builds only. Unpacked extensions read their files straight from disk,
 * so comparing our build stamp against the one we installed with tells us
 * when `bun run dev` rebuilt. Service workers sleep when idle, so the dev
 * content script pings us to wake up and check.
 */
const stamp = () =>
	fetch(chrome.runtime.getURL("build-id.txt"), { cache: "no-store" })
		.then((r) => r.text())
		.catch(() => null);

chrome.runtime.onInstalled.addListener(async () => {
	await chrome.storage.session.set({ buildId: await stamp() });
	for (const tab of await chrome.tabs.query({ url: "https://*.instructure.com/*" })) if (tab.id) chrome.tabs.reload(tab.id);
});

chrome.runtime.onMessage.addListener((msg) => {
	if (msg?.kc !== "dev:check") return;
	void (async () => {
		const [now, { buildId }] = await Promise.all([stamp(), chrome.storage.session.get("buildId")]);
		// Disabling and re-enabling clears session storage without firing
		// onInstalled, so adopt whatever is on disk as the new baseline.
		if (!buildId) await chrome.storage.session.set({ buildId: now });
		else if (now && now !== buildId) chrome.runtime.reload();
	})();
});
