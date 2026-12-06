import { chroma, luminance, parseColor, type RGBA } from "../shared/color";

/**
 * Canvas has thousands of hardcoded grays spread across compiled Sass and
 * InstUI's hashed emotion classes. Instead of chasing selectors, we read what
 * each element actually paints and tag the neutral ones with a role:
 *
 *   bg-s / bg-e / bg-b   white, light gray, mid gray backgrounds
 *   fg-t / fg-m          near-black and gray text
 *   fg-l                 dark blue text, which in Canvas means link-ish
 *   bd                   light gray borders
 *   ink                  saturated light backgrounds (highlights) that need dark text
 *
 * styles.css maps each role onto the palette. Colored things, like course
 * colors and status badges, have chroma and are left alone.
 */

const ATTR = "data-kc";
const GRAY = 0.16;
const SKIP = new Set(["SCRIPT", "STYLE", "LINK", "META", "IMG", "VIDEO", "PICTURE", "CANVAS", "IFRAME", "OBJECT", "EMBED", "svg", "SVG", "NOSCRIPT", "BR", "HR", "TEMPLATE"]);
const SKIP_SELECTOR = ".ic-DashboardCard__header_image, .ic-DashboardCard__header_hero, [data-kc-skip], .kc-keep";

/**
 * The blues Canvas and InstUI use for links and accents. Matching these, not
 * "anything blue", keeps course colors (often blue too) as the user set them.
 */
const CANVAS_BLUES = ["#0374b5", "#2b7abc", "#0770a3", "#008ee2", "#0e68b3", "#2d6ab4", "#1d354f"].map((h) => parseColor(h)!);
function isCanvasBlue(c: RGBA): boolean {
	return CANVAS_BLUES.some((b) => Math.abs(b.r - c.r) + Math.abs(b.g - c.g) + Math.abs(b.b - c.b) < 40);
}

function classify(el: Element, cs: CSSStyleDeclaration): string {
	const roles: string[] = [];

	const bg = parseColor(cs.backgroundColor);
	if (bg && bg.a >= 0.5) {
		const L = luminance(bg);
		if (chroma(bg) < GRAY) {
			if (L >= 0.9) roles.push("bg-s");
			else if (L >= 0.72) roles.push("bg-e");
			else if (L >= 0.45) roles.push("bg-b");
		} else if (L > 0.55) roles.push("ink");
	}

	const fg = parseColor(cs.color);
	if (fg && !roles.includes("ink")) {
		const L = luminance(fg);
		if (chroma(fg) < GRAY) {
			if (L < 0.07) roles.push("fg-t");
			else if (L < 0.35) roles.push("fg-m");
		} else if (isCanvasBlue(fg)) roles.push("fg-l");
		else if (L < 0.08) roles.push("fg-t");
	}

	for (const side of ["Top", "Right", "Bottom", "Left"] as const) {
		if (parseFloat(cs[`border${side}Width`]) === 0) continue;
		const c = parseColor(cs[`border${side}Color`]);
		if (c && c.a > 0.3 && chroma(c) < GRAY && luminance(c) > 0.4) {
			roles.push("bd");
			break;
		}
	}
	return roles.join(" ");
}

const CHUNK = 400;

/** Tags `root` and its subtree. Reads in chunks, then writes, so we never thrash layout. */
function scan(root: Element, refresh = false) {
	const pending: [Element, string][] = [];
	const flush = () => {
		for (const [el, roles] of pending) {
			if (roles) el.setAttribute(ATTR, roles);
			else el.removeAttribute(ATTR);
		}
		// Let the new colors land while transitions are still frozen, or
		// unfreezing would animate from Canvas's white to our palette.
		for (const [el] of pending) {
			if (!el.hasAttribute(STILL)) continue;
			void getComputedStyle(el).backgroundColor;
			el.removeAttribute(STILL);
		}
		pending.length = 0;
	};

	const walker = document.createTreeWalker(root, NodeFilter.SHOW_ELEMENT, {
		acceptNode(node) {
			const el = node as Element;
			if (SKIP.has(el.tagName) || el.matches(SKIP_SELECTOR)) return NodeFilter.FILTER_REJECT;
			return NodeFilter.FILTER_ACCEPT;
		},
	});

	let el: Element | null = SKIP.has(root.tagName) || root.matches(SKIP_SELECTOR) ? null : root;
	while (el) {
		if (refresh || !el.hasAttribute(ATTR)) {
			const roles = classify(el, settledStyle(el, refresh));
			pending.push([el, roles]);
			if (roles.includes("ink")) {
				const next = skipSubtree(walker, el);
				if (pending.length >= CHUNK) flush();
				el = next;
				continue;
			}
		}
		if (pending.length >= CHUNK) flush();
		el = walker.nextNode() as Element | null;
	}
	flush();
}

/**
 * A color read mid-transition is a lie, and Canvas fades its nav items and
 * buttons. Anything moving, or about to move because we are peeling off our
 * own restyle, gets its transitions frozen (styles.css) so we read where it
 * will come to rest. flush() thaws it.
 */
const STILL = "data-kc-still";
function settledStyle(el: Element, refresh: boolean): CSSStyleDeclaration {
	if (refresh || el.getAnimations().length) el.setAttribute(STILL, "");
	if (refresh) el.removeAttribute(ATTR);
	return getComputedStyle(el);
}

function skipSubtree(walker: TreeWalker, el: Element): Element | null {
	walker.currentNode = el;
	let n: Node | null = walker.nextSibling();
	let cur: Node | null = el;
	while (!n && cur) {
		cur = walker.parentNode();
		n = cur ? walker.nextSibling() : null;
	}
	return n as Element | null;
}

let observer: MutationObserver | null = null;

export function startRecolor() {
	if (observer || !document.body) return;
	scan(document.body);

	const added = new Set<Element>();
	const changed = new Set<Element>();
	let queued = false;
	const run = () => {
		queued = false;
		observer!.disconnect();
		for (const el of added) if (el.isConnected) scan(el);
		for (const el of changed) if (el.isConnected && !added.has(el)) scan(el, true);
		added.clear();
		changed.clear();
		observe();
	};
	observer = new MutationObserver((records) => {
		for (const r of records) {
			if (r.type === "childList") r.addedNodes.forEach((n) => n.nodeType === 1 && added.add(n as Element));
			else changed.add(r.target as Element);
		}
		if (!queued) {
			queued = true;
			requestAnimationFrame(run);
		}
	});
	const observe = () => observer!.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ["class", "style"] });
	observe();
}

export function stopRecolor() {
	observer?.disconnect();
	observer = null;
}
