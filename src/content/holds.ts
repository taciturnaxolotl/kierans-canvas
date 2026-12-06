/**
 * Canvas fills some boxes in well after first paint (the dashboard header, a
 * course's recent announcements), shoving everything under them down. We
 * remember how tall each came out on this page last time and hold that much
 * room while it is still empty. Heights only, kept in this origin's
 * localStorage so they apply before Canvas paints.
 */
const KEY = "kc:holds";
const BOXES = ["#dashboard_header_container", "#announcements_on_home_page"];
const PAGES = 40;

type Holds = Record<string, Record<string, number>>;

let started = false;

export function holdSpace() {
	if (started) return;
	started = true;
	const page = location.pathname.replace(/\/+$/, "") || "/";
	let all: Holds = {};
	try {
		all = JSON.parse(localStorage.getItem(KEY) ?? "{}");
	} catch {}

	const style = document.createElement("style");
	style.textContent = Object.entries(all[page] ?? {})
		.map(([sel, px]) => `${sel}:empty { min-height: ${px}px; }`)
		.join("\n");
	(document.head ?? document.documentElement).append(style);

	// Once Canvas has had its chance: write down what it drew, and let go of a
	// box it left empty this time.
	const settle = () =>
		setTimeout(() => {
			style.remove();
			const heights = BOXES.flatMap((sel) => {
				const px = Math.round(document.querySelector(sel)?.getBoundingClientRect().height ?? 0);
				return px > 0 ? [[sel, px] as const] : [];
			});
			delete all[page];
			if (heights.length) all[page] = Object.fromEntries(heights);
			const keep = Object.entries(all).slice(-PAGES);
			try {
				localStorage.setItem(KEY, JSON.stringify(Object.fromEntries(keep)));
			} catch {}
		}, 4000);
	if (document.readyState === "complete") settle();
	else addEventListener("load", settle, { once: true });
}
