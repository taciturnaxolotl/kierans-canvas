/** A page enhancement that can be torn down, and optionally refreshed when settings change. */
export type Feature = { stop(): void; update?(): void };

type Attrs = Record<string, string | number | boolean | EventListener | undefined>;

/** Tiny element builder. Everything we inject is small enough not to need more. */
export function h<K extends keyof HTMLElementTagNameMap>(tag: K, attrs: Attrs = {}, ...children: (Node | string | null | undefined | false)[]): HTMLElementTagNameMap[K] {
	const el = document.createElement(tag);
	for (const [k, v] of Object.entries(attrs)) {
		if (v === undefined || v === false) continue;
		if (k.startsWith("on") && typeof v === "function") el.addEventListener(k.slice(2), v);
		else if (k === "style") el.style.cssText = String(v);
		else el.setAttribute(k, v === true ? "" : String(v));
	}
	for (const c of children) if (c) el.append(c);
	return el;
}

export function ready(): Promise<void> {
	if (document.readyState !== "loading") return Promise.resolve();
	return new Promise((r) => document.addEventListener("DOMContentLoaded", () => r(), { once: true }));
}

/**
 * Calls `fn` for every element matching `selector`, now and as Canvas's React
 * renders more. Returns a stop function.
 */
export function each(selector: string, fn: (el: Element) => void): () => void {
	const seen = new WeakSet<Element>();
	const run = () => {
		for (const el of document.querySelectorAll(selector)) {
			if (seen.has(el)) continue;
			seen.add(el);
			fn(el);
		}
	};
	run();
	let queued = false;
	const mo = new MutationObserver(() => {
		if (queued) return;
		queued = true;
		requestAnimationFrame(() => {
			queued = false;
			run();
		});
	});
	mo.observe(document.documentElement, { childList: true, subtree: true });
	return () => mo.disconnect();
}

/**
 * Runs `fn` after any DOM change, at most once a frame. For idempotent
 * "make sure our bits are there" passes, since React may wipe them on rerender.
 */
export function onMutate(fn: () => void): () => void {
	let queued = false;
	const mo = new MutationObserver(() => {
		if (queued) return;
		queued = true;
		requestAnimationFrame(() => {
			queued = false;
			mo.disconnect();
			fn();
			mo.observe(document.documentElement, { childList: true, subtree: true });
		});
	});
	fn();
	mo.observe(document.documentElement, { childList: true, subtree: true });
	return () => mo.disconnect();
}

export const path = () => location.pathname.replace(/\/+$/, "") || "/";
