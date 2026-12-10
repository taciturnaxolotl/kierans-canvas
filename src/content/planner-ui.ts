import { celebrate } from "./confetti";
import { h, svg } from "./dom";
import { courseOf, isDone, isRead, keyOf, NEWS_TYPES, type PlannerItem } from "./planner-item";
import { planner } from "./planner";

/** Planner controls shared by the course cards and the To Do sidebar. */

let confettiOn = () => true;
/** Lets the content script hand in the live setting without a settings import cycle. */
export function setConfettiSetting(read: () => boolean) {
	confettiOn = read;
}

function checkIcon(): SVGSVGElement {
	return svg(
		"svg",
		{ viewBox: "0 0 16 16", "aria-hidden": "true" },
		svg("path", { d: "M4 8.5l2.5 2.5L12 5.5", fill: "none", stroke: "currentColor", "stroke-width": "2", "stroke-linecap": "round", "stroke-linejoin": "round" }),
	);
}

/**
 * The circle that checks an item off (or marks an announcement read), in
 * Canvas's planner. Null for items Canvas gives us no way to mark, such as
 * group announcements.
 */
export function checkButton(i: PlannerItem): HTMLButtonElement | null {
	const news = NEWS_TYPES.has(i.plannable_type);
	if (news && !courseOf(i)) return null;
	const done = news ? isRead(i) : isDone(i);
	const btn = h("button", {
		type: "button",
		class: "kc-check",
		role: "checkbox",
		"data-key": `check:${keyOf(i)}`,
		"aria-checked": String(done),
		"aria-label": `Mark ${i.plannable.title} ${news ? (done ? "unread" : "read") : done ? "not done" : "done"}`,
		title: news ? (done ? "Mark unread" : "Mark read") : undefined,
		onclick: (e: Event) => {
			e.preventDefault();
			e.stopPropagation();
			// Finishing a task earns a little confetti; reading an announcement doesn't.
			if (!news && !done && confettiOn()) {
				const host = btn.closest<HTMLElement>("[style*='--kc-c'], [style*='--kc-course']");
				const color = host && (getComputedStyle(host).getPropertyValue("--kc-c") || getComputedStyle(host).getPropertyValue("--kc-course")).trim();
				void celebrate(btn, color || undefined);
			}
			void (news ? planner.toggleRead(i) : planner.toggle(i));
		},
	});
	btn.append(checkIcon());
	return btn;
}
