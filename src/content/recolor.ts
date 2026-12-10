import { darkTheme, devTimed } from "./dom";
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
 *   in-ink               everything inside one of those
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

	// A color set inline is a deliberate content color (course colors, an
	// instructor's highlighted text); recoloring it as "Canvas blue" erases it.
	const inlineColor = !!(el as HTMLElement).style?.color;
	const fg = inlineColor ? null : parseColor(cs.color);
	if (fg && !roles.includes("ink")) {
		const L = luminance(fg);
		if (chroma(fg) < GRAY) {
			if (L < 0.07) roles.push("fg-t");
			else if (L < 0.35) roles.push("fg-m");
		} else if (isCanvasBlue(fg)) roles.push("fg-l");
		else if (L < 0.08 && chroma(fg) < 0.3) roles.push("fg-t");
		else if (darkTheme() && L < 0.18) {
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

	// Our own widgets are .kc-keep on their root; anything re-rendered inside
	// them (or revealed later) is theirs, not ours to recolor.
	let el: Element | null = SKIP.has(root.tagName) || root.closest(SKIP_SELECTOR) ? null : root;
	while (el) {
		if (!el.hasAttribute(ATTR)) {
			const cs = getComputedStyle(el);
			// Hidden branches (collapsed modules, closed menus, templates) are most
			// of a big Canvas page. Leave them unread: showing one changes an
			// ancestor, and that change scans what's under it.
			if (cs.display === "none") {
				el.setAttribute(HID, "");
				el = skipSubtree(walker, el);
				continue;
			}
			el.removeAttribute(HID);
			// Mid-animation colors lie; those are read again once frozen (below).
			// Asking for animations is costly, so only where some are declared.
			if ((cs.transitionDuration !== "0s" || cs.animationName !== "none") && el.getAnimations().length) moving.push(el);
			const reading = classify(el, cs);
			readings.push([el, reading]);
			if (reading.roles.includes("ink")) {
				for (const child of el.querySelectorAll("*")) readings.push([child, { roles: "in-ink" }]);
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
	// Only elements we restyled need peeling back to see Canvas's colors; the
	// rest read true as they are, and are written only if they gained a role.
	for (const el of live) {
		if (!el.getAttribute(ATTR)) continue;
		el.setAttribute(STILL, "");
		el.removeAttribute(ATTR);
		(el as HTMLElement).style?.removeProperty("--kc-fg");
	}
	const readings = live.map((el) => [el, classify(el, getComputedStyle(el))] as [Element, Reading]);
	apply(readings.filter(([el, r]) => r.roles || el.getAttribute(ATTR) !== ""));
}

/** Re-reads content we just built from Canvas's HTML: the recolor engine
 * never reaches past a .kc-keep root, but our palette covers this too. */
export function retag(root: Element) {
	if (!root.isConnected) return;
	const els = [root, ...root.querySelectorAll("*")].filter((el) => el.closest(SKIP_SELECTOR));
	for (const el of els) el.removeAttribute(ATTR);
	reread(els);
}

/**
 * Hidden branches skipped by scan() carry this mark, so a change above one
 * can find and read it once it shows, without walking everything around it.
 * No stylesheet mentions it, so setting it costs no restyle.
 */
const HID = "data-kc-hid";

function scanRevealed(root: Element) {
	const marked = root.hasAttribute(HID) ? [root] : [];
	marked.push(...root.querySelectorAll(`[${HID}]`));
	for (const el of marked) if (el.isConnected && getComputedStyle(el).display !== "none") scan(el);
}

/** The inline-style properties classify() looks at; other style changes cannot move a reading. */
const PAINT = ["color", "backgroundColor", "display"].concat(["Top", "Right", "Bottom", "Left"].flatMap((s) => [`border${s}Color`, `border${s}Width`, `border${s}Style`]));
const scratch = document.createElement("div").style;
function paintOf(css: string): string {
	scratch.cssText = css;
	return PAINT.map((p) => scratch.getPropertyValue(p.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`))).join("|");
}

/** Whether an attribute change could alter what the element paints. */
function repaints(r: MutationRecord): boolean {
	const el = r.target as Element;
	const now = el.getAttribute(r.attributeName!) ?? "";
	if (r.attributeName === "style") return paintOf(r.oldValue ?? "") !== paintOf(now);
	// Canvas often rewrites a class attribute with the same classes, reformatted.
	const was = new Set((r.oldValue ?? "").split(/\s+/).filter(Boolean));
	const is = now.split(/\s+/).filter(Boolean);
	return is.length !== was.size || is.some((c) => !was.has(c));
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

export function startRecolor() {
	if (observer || !document.body) return;
	devTimed("initial", () => scan(document.body));

	// Elements added recently, in case styles for them arrive after them.
	let recent: { at: number; el: Element }[] = [{ at: performance.now(), el: document.body }];
	const added = new Set<Element>();
	const changed = new Set<Element>();
	const shown = new Set<Element>();
	let queued = false;
	// We only ever write while this observer is disconnected, so our own
	// attribute and inline-style changes never come back around as mutations.
	const run = () => devTimed("mutations", runNow);
	const runNow = () => {
		queued = false;
		observer!.disconnect();
		for (const el of added) if (el.isConnected) scan(el);
		const now = performance.now();
		recent = recent.filter((r) => now - r.at < 2000 && r.el.isConnected);
		for (const el of added) if (!(SKIP.has(el.tagName) || el.closest(SKIP_SELECTOR))) recent.push({ at: now, el });
		const touched = [...changed].filter((el) => !added.has(el));
		reread(touched);
		// A change may have revealed a branch that was hidden when scanned.
		for (const el of touched) if (el.isConnected) scanRevealed(el);
		for (const el of shown) if (el.isConnected) scanRevealed(el);
		added.clear();
		changed.clear();
		shown.clear();
		observe();
	};
	observer = new MutationObserver((records) => {
		for (const r of records) {
			if (r.type === "childList") r.addedNodes.forEach((n) => n.nodeType === 1 && added.add(n as Element));
			else if (r.attributeName === "class" || r.attributeName === "style") {
				if (repaints(r)) changed.add(r.target as Element);
			}
			// These only show or hide things, often a sibling via CSS (`[aria-expanded] + ...`).
			else shown.add((r.target as Element).parentElement ?? (r.target as Element));
		}
		// Straight away, not next frame: React often commits inside an animation
		// frame, and waiting for the following one lets new rows paint once in
		// Canvas's white first. Mutation callbacks run before that paint.
		if (!queued && (added.size || changed.size || shown.size)) {
			queued = true;
			run();
		}
	});
	const observe = () => observer!.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ["class", "style", "hidden", "open", "aria-expanded"], attributeOldValue: true });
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
			devTimed("late-styles", () => apply(els.map((el) => [el, classify(el, getComputedStyle(el))] as [Element, Reading]).filter(([, r]) => r.roles)));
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
