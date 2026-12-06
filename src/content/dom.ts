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

/**
 * Re-renders without losing the user's place: if focus was on a control
 * inside `scope` that carries a `data-key`, the control with the same key
 * gets focus back after `render` replaces the DOM.
 */
export function keepFocus(scope: Element, render: () => void) {
	const active = document.activeElement;
	const key = active && scope.contains(active) ? active.getAttribute("data-key") : null;
	render();
	if (key) scope.querySelector<HTMLElement>(`[data-key="${CSS.escape(key)}"]`)?.focus({ preventScroll: true });
}

export const path = () => location.pathname.replace(/\/+$/, "") || "/";
