import { chroma, liftForDark, luminance, parseColor, toHex, type RGBA } from "../shared/color";

/**
 * Canvas has thousands of hardcoded grays spread across compiled Sass and
 * InstUI's hashed emotion classes. Instead of chasing selectors, we read what
 * each element actually paints and tag the neutral ones with a role:
 *
 *   bg-p                 white areas the size of the page: page background
 *   bg-s / bg-e / bg-b   white, light gray, mid gray backgrounds
 *   fg-t / fg-m          near-black and gray text
 *   fg-l                 dark blue text, which in Canvas means link-ish
 *   fg-c                 other colored text too dark to read on a dark page
 *                        (code, error red, success green): lifted, hue kept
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

const darkPage = () => document.documentElement.getAttribute("data-kc-theme") === "dark";

function isPageSized(el: Element): boolean {
	const { clientWidth: w, clientHeight: h } = el as HTMLElement;
	return w > innerWidth * 0.45 && h > innerHeight * 0.45;
}

type Reading = { roles: string; fg?: string; eases?: boolean };

/** Pure read: what role(s) an element plays, from the colors it paints. */
function classify(el: Element, cs: CSSStyleDeclaration): Reading {
	const roles: string[] = [];
	let fgOut: string | undefined;

	const bg = parseColor(cs.backgroundColor);
	if (bg && bg.a >= 0.5) {
		const L = luminance(bg);
		if (chroma(bg) < GRAY) {
			// Canvas paints whole page regions white. As "surfaces" they become
			// islands against the page color, so treat anything page-sized as page.
			if (L >= 0.9) roles.push(isPageSized(el) ? "bg-p" : "bg-s");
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
		else if (L < 0.08 && chroma(fg) < 0.3) roles.push("fg-t");
		else if (darkPage() && L < 0.18) {
			roles.push("fg-c");
			fgOut = toHex(liftForDark(fg));
		}
	}

	for (const side of ["Top", "Right", "Bottom", "Left"] as const) {
		if (parseFloat(cs[`border${side}Width`]) === 0) continue;
		const c = parseColor(cs[`border${side}Color`]);
		if (c && c.a > 0.3 && chroma(c) < GRAY && luminance(c) > 0.4) {
			roles.push("bd");
			break;
		}
	}
	// Elements that transition their colors would visibly fade from Canvas's
	// white into the theme when tagged; apply() freezes them for that write.
	const eases = cs.transitionDuration !== "0s" && /all|color|background|border/.test(cs.transitionProperty);
	return { roles: roles.join(" "), fg: fgOut, eases };
}

const CHUNK = 400;

/**
 * Applies readings. Elements with no role still get an empty `data-kc`, so
 * "already read" is a cheap attribute check and they are not read again.
 */
function apply(readings: [Element, Reading][]) {
	for (const [el, { roles, fg, eases }] of readings) {
		if (eases && roles) el.setAttribute(STILL, "");
		el.setAttribute(ATTR, roles);
		if (fg) (el as HTMLElement).style.setProperty("--kc-fg", fg);
	}
	// Let the new colors land while transitions are still frozen, or
	// unfreezing would animate from Canvas's white to our palette.
	for (const [el] of readings) {
		if (!el.hasAttribute(STILL)) continue;
		void getComputedStyle(el).backgroundColor;
		el.removeAttribute(STILL);
	}
}

/** Tags `root` and its unread subtree. All reads happen before any writes, chunk by chunk. */
function scan(root: Element) {
	const readings: [Element, Reading][] = [];
	const moving: Element[] = [];
	const walker = document.createTreeWalker(root, NodeFilter.SHOW_ELEMENT, {
		acceptNode(node) {
			const el = node as Element;
			if (SKIP.has(el.tagName) || el.matches(SKIP_SELECTOR)) return NodeFilter.FILTER_REJECT;
			return NodeFilter.FILTER_ACCEPT;
		},
	});

	let el: Element | null = SKIP.has(root.tagName) || root.matches(SKIP_SELECTOR) ? null : root;
	while (el) {
		if (!el.hasAttribute(ATTR)) {
			// Mid-animation colors lie; those are read again once frozen (below).
			if (el.getAnimations().length) moving.push(el);
			const reading = classify(el, getComputedStyle(el));
			readings.push([el, reading]);
			if (reading.roles.includes("ink")) {
				const next = skipSubtree(walker, el);
				if (readings.length >= CHUNK) apply(readings.splice(0));
				el = next;
				continue;
			}
		}
		if (readings.length >= CHUNK) apply(readings.splice(0));
		el = walker.nextNode() as Element | null;
	}
	apply(readings);
	if (moving.length) reread(moving);
}

/**
 * Reads elements again from scratch: Canvas changed their classes or
 * styles, or they were caught mid-animation. Only these elements, never
 * their subtrees; batched as write (unstyle, freeze), read all, write all.
 */
function reread(els: Element[]) {
	const live = els.filter((el) => el.isConnected && !el.closest(SKIP_SELECTOR));
	for (const el of live) {
		el.setAttribute(STILL, "");
		el.removeAttribute(ATTR);
		(el as HTMLElement).style?.removeProperty("--kc-fg");
	}
	apply(live.map((el) => [el, classify(el, getComputedStyle(el))]));
}

/**
 * A color read mid-transition is a lie, and Canvas fades its nav items and
 * buttons. Anything moving, or about to move because we are peeling off our
 * own restyle, gets its transitions frozen (styles.css) so we read where it
 * will come to rest. apply() thaws it.
 */
const STILL = "data-kc-still";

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
let headObserver: MutationObserver | null = null;

/** Dev builds: total main-thread time spent recoloring, readable by the test harness. */
function timed<T>(label: string, fn: () => T): T {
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

export function startRecolor() {
	if (observer || !document.body) return;
	timed("initial", () => scan(document.body));

	// Elements added recently, in case styles for them arrive after them.
	let recent: { at: number; el: Element }[] = [{ at: performance.now(), el: document.body }];
	const added = new Set<Element>();
	const changed = new Set<Element>();
	let queued = false;
	// We only ever write while this observer is disconnected, so our own
	// attribute and inline-style changes never come back around as mutations.
	const run = () => timed("mutations", runNow);
	const runNow = () => {
		queued = false;
		observer!.disconnect();
		for (const el of added) if (el.isConnected) scan(el);
		const now = performance.now();
		recent = recent.filter((r) => now - r.at < 2000 && r.el.isConnected);
		for (const el of added) recent.push({ at: now, el });
		reread([...changed].filter((el) => !added.has(el)));
		added.clear();
		changed.clear();
		observe();
	};
	observer = new MutationObserver((records) => {
		for (const r of records) {
			if (r.type === "childList") r.addedNodes.forEach((n) => n.nodeType === 1 && added.add(n as Element));
			else changed.add(r.target as Element);
		}
		// Straight away, not next frame: React often commits inside an animation
		// frame, and waiting for the following one lets new rows paint once in
		// Canvas's white first. Mutation callbacks run before that paint.
		if (!queued) {
			queued = true;
			run();
		}
	});
	const observe = () => observer!.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ["class", "style"] });
	observe();

	// InstUI injects its CSS into <head> after the elements it styles exist,
	// so a freshly added element can be read before it has its real colors.
	// When new styles land, read the recent arrivals again, once things settle.
	let restyle: ReturnType<typeof setTimeout> | undefined;
	headObserver = new MutationObserver(() => {
		clearTimeout(restyle);
		restyle = setTimeout(() => {
			const now = performance.now();
			recent = recent.filter((r) => now - r.at < 2500 && r.el.isConnected);
			if (!observer || !recent.length) return;
			observer.disconnect();
			// Something read before its styles arrived looked unstyled, so it got no
			// role. Those are the only readings a late stylesheet can have made wrong.
			const els = recent.flatMap((r) => [r.el, ...r.el.querySelectorAll(`[${ATTR}=""]`)]).filter((el) => el.getAttribute(ATTR) === "");
			recent = [];
			// Role-less elements carry none of our styling, so they can be read as
			// they are, all reads and no writes, and only the ones that changed written.
			timed("late-styles", () => apply(els.map((el) => [el, classify(el, getComputedStyle(el))] as [Element, Reading]).filter(([, r]) => r.roles)));
			observe();
		}, 250);
	});
	headObserver.observe(document.head, { childList: true });
}

export function stopRecolor() {
	observer?.disconnect();
	observer = null;
	headObserver?.disconnect();
	headObserver = null;
}
