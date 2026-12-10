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

const svgNS = "http://www.w3.org/2000/svg";

type SvgAttrs = Record<string, string | number | undefined>;

/** The SVG sibling of `h`: namespaced createElement plus plain attributes. */
export function svg<K extends keyof SVGElementTagNameMap>(tag: K, attrs: SvgAttrs = {}, ...children: (Node | string | null | undefined | false)[]): SVGElementTagNameMap[K] {
	const el = document.createElementNS(svgNS, tag);
	for (const [k, v] of Object.entries(attrs)) {
		if (v === undefined) continue;
		// The one attribute that is a property, matched with h() above.
		if (k === "style") el.style.cssText = String(v);
		else el.setAttribute(k, String(v));
	}
	for (const c of children) if (c) el.append(c);
	return el;
}

/** Whether our dark palette is on; the CSS switches key off the same attribute. */
export const darkTheme = () => document.documentElement.getAttribute("data-kc-theme") === "dark";

export function ready(): Promise<void> {
	if (document.readyState !== "loading") return Promise.resolve();
	return new Promise((r) => document.addEventListener("DOMContentLoaded", () => r(), { once: true }));
}

/**
 * Runs `fn` after any DOM change, at most once a frame. For idempotent
 * "make sure our bits are there" passes, since React may wipe them on rerender.
 */
export function onMutate(fn: () => void, label = "onMutate"): () => void {
	let queued = false;
	const run = () => devTimed(label, fn);
	const mo = new MutationObserver(() => {
		if (queued) return;
		queued = true;
		requestAnimationFrame(() => {
			queued = false;
			mo.disconnect();
			run();
			mo.observe(document.documentElement, { childList: true, subtree: true });
		});
	});
	run();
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

/** Dev builds: adds a call's main-thread time to `data-kc-cost` for the test harness. */
export function devTimed<T>(label: string, fn: () => T): T {
	if (process.env.KC_DEV) {
		const t = performance.now();
		try {
			return fn();
		} finally {
			const html = document.documentElement;
			const spent = performance.now() - t;
			const prev = JSON.parse(html.getAttribute("data-kc-cost") ?? "{}");
			prev[label] = Math.round(((prev[label] ?? 0) + spent) * 10) / 10;
			prev[`${label}#`] = (prev[`${label}#`] ?? 0) + 1;
			prev.max = Math.max(prev.max ?? 0, Math.round(spent * 10) / 10);
			html.setAttribute("data-kc-cost", JSON.stringify(prev));
		}
	}
	return fn();
}
