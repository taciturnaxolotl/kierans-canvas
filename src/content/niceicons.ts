import { onMutate, type Feature } from "./dom";
import { icon, type IconName } from "./icons";

/**
 * Swaps Canvas's icons for Lucide ones, keyed by what each icon means, not
 * where it sits. Canvas's own icon stays in the DOM, hidden, so turning this
 * off is just removing ours.
 */
const NAV: Record<string, IconName> = {
	global_nav_dashboard_link: "gauge",
	global_nav_courses_link: "book-open",
	global_nav_groups_link: "users",
	global_nav_calendar_link: "calendar",
	global_nav_conversations_link: "inbox",
	global_nav_history_link: "history",
	global_nav_help_link: "circle-help",
};

/** InstUI icon names, used on course cards and in lists. */
const BY_NAME: Record<string, IconName> = {
	IconAnnouncement: "megaphone",
	IconAssignment: "notebook-pen",
	IconDiscussion: "messages",
	IconFolder: "folder",
	IconQuiz: "clipboard-check",
	IconDocument: "file-text",
	IconCalendarMonth: "calendar",
	IconVideo: "video",
};

function swap(original: Element, name: IconName, cls: string) {
	if (original.previousElementSibling?.classList.contains("kc-icon")) return;
	original.setAttribute("data-kc-replaced", "");
	original.before(icon(name, `kc-icon ${cls}`));
}

export function niceIcons(): Feature {
	const stop = onMutate(() => {
		for (const [id, name] of Object.entries(NAV)) {
			const svg = document.querySelector(`#${id} svg.ic-icon-svg:not([data-kc-replaced])`);
			if (svg) swap(svg, name, "kc-icon-nav");
		}
		for (const dots of document.querySelectorAll(".ic-DashboardCard__header-button i.icon-more:not([data-kc-replaced])")) swap(dots, "ellipsis", "kc-icon-more");
		for (const svg of document.querySelectorAll(".ic-DashboardCard__action svg[name]:not([data-kc-replaced])")) {
			const name = BY_NAME[svg.getAttribute("name")!];
			if (name) swap(svg, name, "kc-icon-card");
		}
	}, "icons");
	return {
		stop() {
			stop();
			document.querySelectorAll(".kc-icon-nav, .kc-icon-card, .kc-icon-more").forEach((n) => n.remove());
			document.querySelectorAll("[data-kc-replaced]").forEach((n) => n.removeAttribute("data-kc-replaced"));
		},
	};
}
