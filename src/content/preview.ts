import { get } from "./canvas";
import { h } from "./dom";
import { courseOf, type PlannerItem } from "./planner";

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
	const key = `${i.plannable_type}:${i.plannable_id}`;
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

/**
 * Canvas's own rich content, made inert for a preview: no scripts, frames,
 * forms, or handlers; links still work. Parsed, never assigned as HTML.
 */
function sanitized(html: string): Node[] {
	const doc = new DOMParser().parseFromString(html, "text/html");
	doc.querySelectorAll("script, style, iframe, object, embed, form, link, meta, video, audio").forEach((n) => n.remove());
	for (const el of doc.body.querySelectorAll("*")) {
		for (const a of [...el.attributes]) {
			if (/^on/i.test(a.name) || (/^(href|src)$/i.test(a.name) && /^\s*javascript:/i.test(a.value))) el.removeAttribute(a.name);
		}
		if (el.tagName === "A") el.setAttribute("target", "_blank");
	}
	return [...doc.body.childNodes].map((n) => document.importNode(n, true));
}

let pop: HTMLElement | null = null;
let showTimer: ReturnType<typeof setTimeout> | undefined;
let hideTimer: ReturnType<typeof setTimeout> | undefined;
let current: Element | null = null;

function hide() {
	clearTimeout(showTimer);
	hideTimer = setTimeout(() => {
		pop?.remove();
		pop = null;
		current = null;
	}, 120);
}

async function show(card: HTMLElement, i: PlannerItem) {
	clearTimeout(hideTimer);
	if (current === card) return;
	current = card;
	pop?.remove();
	const content = h("div", { class: "kc-preview-body" }, h("p", { class: "kc-preview-empty" }, "Loading…"));
	pop = h("aside", { class: "kc-preview kc-keep", role: "tooltip" }, h("h3", {}, i.plannable.title), content);
	pop.style.setProperty("--kc-c", card.style.getPropertyValue("--kc-c"));
	pop.addEventListener("mouseenter", () => clearTimeout(hideTimer));
	pop.addEventListener("mouseleave", hide);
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
}

/** Wires a To Do card to show its preview after a short, deliberate hover. */
export function previewOnHover(card: HTMLElement, i: PlannerItem) {
	card.addEventListener("mouseenter", () => {
		clearTimeout(showTimer);
		clearTimeout(hideTimer);
		showTimer = setTimeout(() => void show(card, i), 350);
	});
	card.addEventListener("mouseleave", hide);
}

export function closePreview() {
	clearTimeout(showTimer);
	pop?.remove();
	pop = null;
	current = null;
}
