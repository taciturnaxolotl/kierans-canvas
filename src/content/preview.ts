import { get } from "./canvas";
import { h } from "./dom";
import { retag } from "./recolor";
import { courseOf, keyOf, type PlannerItem } from "./planner-item";

/**
 * Hovering a To Do card shows what it is about, like Better Canvas: the
 * assignment's instructions, the announcement's text, or a note's details,
 * in a card beside the sidebar. Bodies are fetched once and remembered.
 */

const bodies = new Map<string, Promise<string>>();

function source(i: PlannerItem): string | null {
	const c = courseOf(i);
	switch (i.plannable_type) {
		case "assignment":
		case "sub_assignment":
			return c && `/api/v1/courses/${c}/assignments/${i.plannable_id}`;
		case "quiz":
			return c && `/api/v1/courses/${c}/quizzes/${i.plannable_id}`;
		case "discussion_topic":
		case "announcement":
			return c && `/api/v1/courses/${c}/discussion_topics/${i.plannable_id}`;
		case "wiki_page":
			return c && i.html_url ? `/api/v1/courses/${c}/pages/${i.html_url.split("/").pop()}` : null;
		default:
			return null;
	}
}

function body(i: PlannerItem): Promise<string> {
	const key = keyOf(i);
	let p = bodies.get(key);
	if (!p) {
		const url = source(i);
		p = url
			? get<{ description?: string | null; message?: string | null; body?: string | null }>(url).then((r) => r.description ?? r.message ?? r.body ?? "")
			: Promise.resolve((i.plannable as { details?: string }).details ?? "");
		p.catch(() => bodies.delete(key));
		bodies.set(key, p);
	}
	return p;
}

/** What a preview may contain: text structure, tables, links, images. Nothing else survives. */
const TAGS = new Set(["P", "BR", "HR", "DIV", "SPAN", "A", "B", "STRONG", "I", "EM", "U", "S", "SUB", "SUP", "SMALL", "MARK", "CODE", "PRE", "KBD", "BLOCKQUOTE", "UL", "OL", "LI", "DL", "DT", "DD", "H1", "H2", "H3", "H4", "H5", "H6", "TABLE", "THEAD", "TBODY", "TFOOT", "TR", "TH", "TD", "CAPTION", "COLGROUP", "COL", "IMG", "FIGURE", "FIGCAPTION"]);
const ATTRS: Record<string, Set<string>> = {
	A: new Set(["href", "title"]),
	IMG: new Set(["src", "alt", "title", "width", "height"]),
	TD: new Set(["colspan", "rowspan"]),
	TH: new Set(["colspan", "rowspan", "scope"]),
	OL: new Set(["start", "type"]),
};

/** Only web links and Canvas-relative paths; never javascript:, data:, or anything else. */
function safeUrl(raw: string): string | null {
	try {
		const u = new URL(raw, location.origin);
		return u.protocol === "https:" || u.protocol === "http:" ? u.href : null;
	} catch {
		return null;
	}
}

/**
 * Canvas's rich content rebuilt from scratch for a preview: allowed tags
 * keep allowed attributes; everything else is dropped (scripts, frames,
 * SVG, forms, styles, handlers) or unwrapped to its text. Canvas already
 * sanitizes on its side; this is the second lock, since discussion text
 * can come from other users. Parsed, never assigned as HTML.
 */
function sanitized(html: string): Node[] {
	const doc = new DOMParser().parseFromString(html, "text/html");
	const clean = (node: Node): Node[] => {
		if (node.nodeType === Node.TEXT_NODE) return [document.createTextNode(node.textContent ?? "")];
		if (node.nodeType !== Node.ELEMENT_NODE) return [];
		const el = node as Element;
		const kids = [...el.childNodes].flatMap(clean);
		if (!TAGS.has(el.tagName)) {
			// Unknown wrappers keep their text; anything executable or embedded is dropped whole.
			return /^(SCRIPT|STYLE|IFRAME|FRAME|OBJECT|EMBED|SVG|MATH|TEMPLATE|FORM|NOSCRIPT|BASE|LINK|META|VIDEO|AUDIO|CANVAS)$/i.test(el.tagName) ? [] : kids;
		}
		const out = document.createElement(el.tagName.toLowerCase());
		for (const name of ATTRS[el.tagName] ?? []) {
			const value = el.getAttribute(name);
			if (value == null) continue;
			if (name === "href" || name === "src") {
				const url = safeUrl(value);
				if (url) out.setAttribute(name, url);
			} else out.setAttribute(name, value);
		}
		if (el.tagName === "A") {
			out.setAttribute("target", "_blank");
			out.setAttribute("rel", "noopener noreferrer");
		}
		out.append(...kids);
		return [out];
	};
	return [...doc.body.childNodes].flatMap(clean);
}

let pop: HTMLElement | null = null;
let showTimer: ReturnType<typeof setTimeout> | undefined;
let hideTimer: ReturnType<typeof setTimeout> | undefined;
let current: HTMLElement | null = null;
let currentKey: string | null = null;
/** The newest card element for each item: re-renders replace cards under a still pointer. */
const latest = new Map<string, { card: HTMLElement; i: PlannerItem; label: string }>();
/** The item the pointer (or keyboard) is on, waiting out the open delay. */
let pendingKey: string | null = null;
const POP_ID = "kc-preview";

function hide() {
	clearTimeout(showTimer);
	hideTimer = setTimeout(closePreview, 120);
}

async function show(card: HTMLElement, i: PlannerItem, label: string) {
	clearTimeout(hideTimer);
	if (current === card) return;
	closePreview();
	current = card;
	currentKey = keyOf(i);
	const content = h("div", { class: "kc-preview-body" }, h("p", { class: "kc-preview-empty" }, "Loading…"));
	pop = h("aside", { id: POP_ID, class: "kc-preview kc-keep", role: "tooltip" }, label ? h("span", { class: "kc-preview-course" }, label) : "", h("h3", {}, i.plannable.title), content);
	pop.style.setProperty("--kc-c", card.style.getPropertyValue("--kc-c"));
	pop.addEventListener("mouseenter", () => clearTimeout(hideTimer));
	pop.addEventListener("mouseleave", hide);
	card.setAttribute("aria-describedby", POP_ID);
	document.body.append(pop);

	// Beside the card, toward the page; clamped to the viewport.
	const r = card.getBoundingClientRect();
	const w = Math.min(400, r.left - 24);
	pop.style.width = `${Math.max(260, w)}px`;
	const left = w >= 260 ? r.left - Math.max(260, w) - 12 : Math.max(8, r.left);
	pop.style.left = `${left}px`;
	pop.style.top = `${Math.max(8, Math.min(r.top, innerHeight - 340))}px`;

	const html = await body(i).catch(() => "");
	if (current !== card || !pop) return;
	const nodes = html.trim() ? sanitized(html) : [];
	content.replaceChildren(...(nodes.length ? nodes : [h("p", { class: "kc-preview-empty" }, "No details.")]));
	// Our CSS themes the bare blocks; retag pulls links and inline colors in too.
	retag(content);
}

/** Long enough that the pointer has clearly settled; keyboard focus opens at once. */
const HOVER_MS = 1200;

/** Wires a To Do card to its preview: a deliberate hover, or keyboard focus. */
export function previewOnHover(card: HTMLElement, i: PlannerItem, label = "") {
	const key = keyOf(i);
	latest.set(key, { card, i, label });
	// A re-render replaced the card this preview belongs to: follow the new one.
	if (pop && currentKey === key) {
		current = card;
		card.setAttribute("aria-describedby", POP_ID);
		clearTimeout(hideTimer);
	}
	const soon = (delay = HOVER_MS) => {
		clearTimeout(showTimer);
		clearTimeout(hideTimer);
		pendingKey = key;
		showTimer = setTimeout(() => {
			const target = latest.get(key);
			if (pendingKey === key && target?.card.isConnected) void show(target.card, target.i, target.label);
		}, delay);
	};
	const leave = () => {
		if (pendingKey === key) pendingKey = null;
		hide();
	};
	card.addEventListener("mouseenter", () => soon());
	card.addEventListener("mouseleave", leave);
	card.addEventListener("focusin", (e) => {
		// keepFocus re-focuses the check after a toggle; a row on its way out
		// must not pop a preview open for the 300ms it has left.
		if (!card.closest(".kc-leaving") && (e.target as Element).matches(":focus-visible")) soon(0);
	});
	card.addEventListener("focusout", (e) => {
		if (!card.contains(e.relatedTarget as Node)) leave();
	});
}

/** After a re-render: close the preview only if its card is truly gone. */
export function closeOrphanedPreview() {
	if (pop && !current?.isConnected) closePreview();
}

export function closePreview() {
	clearTimeout(showTimer);
	clearTimeout(hideTimer);
	pop?.remove();
	pop = null;
	current?.removeAttribute("aria-describedby");
	current = null;
	currentKey = null;
}

addEventListener("keydown", (e: KeyboardEvent) => e.key === "Escape" && pop && closePreview());
// Scrolling the page moves the card out from under the preview; scrolling
// the preview itself is just reading it.
addEventListener(
	"scroll",
	(e) => {
		if (pop && !pop.contains(e.target as Node)) closePreview();
	},
	{ capture: true, passive: true },
);
