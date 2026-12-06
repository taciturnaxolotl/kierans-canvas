import { CARD_PALETTES, FONTS, PALETTE_KEYS, THEME_PRESETS } from "../shared/palettes";
import { DEFAULTS, loadSettings, saveSettings, type SettingKey, type Settings, type ThemeMode } from "../shared/settings";
import type { NativeFlag, NativeRequest, NativeState } from "../content/native";
import { syncSites } from "../shared/sites";

type El = HTMLElement;

function h<K extends keyof HTMLElementTagNameMap>(tag: K, attrs: Record<string, unknown> = {}, ...kids: (Node | string | null | false | undefined)[]): HTMLElementTagNameMap[K] {
	const el = document.createElement(tag);
	for (const [k, v] of Object.entries(attrs)) {
		if (v === undefined || v === false || v === null) continue;
		if (k.startsWith("on") && typeof v === "function") el.addEventListener(k.slice(2), v as EventListener);
		else if (k in el && typeof v !== "string") (el as any)[k] = v;
		else el.setAttribute(k, v === true ? "" : String(v));
	}
	for (const kid of kids) if (kid) el.append(kid);
	return el;
}

let s: Settings = DEFAULTS;

/**
 * Sync storage allows about two writes a second, and every write reruns
 * every open Canvas tab. Dragging a color picker would blow through both,
 * so rapid edits coalesce into one write once the hand stops.
 */
let pending: Partial<Settings> = {};
let pendingTimer: ReturnType<typeof setTimeout> | undefined;
function saveSoon(patch: Partial<Settings>) {
	pending = { ...pending, ...patch };
	clearTimeout(pendingTimer);
	pendingTimer = setTimeout(() => {
		void saveSettings(pending).catch((e) => console.warn("[kierans-canvas] save", e));
		pending = {};
	}, 250);
}
addEventListener("pagehide", () => {
	if (pendingTimer && Object.keys(pending).length) void saveSettings(pending);
});
const set = (patch: Partial<Settings>) => {
	s = { ...s, ...patch };
	void saveSettings(patch);
	render();
};

// ---------- controls ----------

type BoolKey = { [K in SettingKey]: Settings[K] extends boolean ? K : never }[SettingKey];

function toggle(key: BoolKey, label: string, opts: { hint?: string; sub?: boolean; show?: boolean } = {}): El {
	return h(
		"label",
		{ class: opts.sub ? "row sub" : "row", hidden: opts.show === false },
		h("span", {}, label, opts.hint ? h("small", {}, opts.hint) : null),
		h("input", { type: "checkbox", class: "switch", "data-key": key, checked: s[key], onchange: (e: Event) => set({ [key]: (e.target as HTMLInputElement).checked }) }),
	);
}

function section(title: string, ...kids: (Node | null | false)[]): El {
	return h("section", {}, h("h2", {}, title), ...kids);
}

// ---------- header: theme mode ----------

const MODES: [ThemeMode, string][] = [
	["off", "Off"],
	["on", "On"],
	["system", "System"],
	["schedule", "Schedule"],
];

function renderMode() {
	const el = document.getElementById("mode")!;
	el.replaceChildren(
		...MODES.map(([mode, label]) =>
			h("button", { role: "radio", "data-key": `mode:${mode}`, "aria-checked": String(s.themeMode === mode), onclick: () => set({ themeMode: mode }) }, label),
		),
	);
}

// ---------- sections ----------

function themeSection(): El {
	// "Canvas" is no theme at all: Canvas exactly as the school styled it.
	const canvasTile = h(
		"button",
		{ class: "preset", "data-key": "preset:canvas", "aria-pressed": String(s.themeMode === "off"), title: "Canvas as your school styles it", onclick: () => set({ themeMode: "off" }) },
		h(
			"span",
			{ class: "swatch", style: "background:#f5f5f5" },
			h("i", { style: "background:var(--canvas-nav, #394b58)" }),
			h("i", {}, h("b", { style: "background:#fff;box-shadow:0 0 0 1px #c7cdd1" })),
			h("i", {}, h("u", { style: "background:#0374b5" })),
		),
		"Canvas",
	);
	const presets = h(
		"div",
		{ class: "presets" },
		canvasTile,
		...THEME_PRESETS.map((p) =>
			h(
				"button",
				{
					class: "preset",
					"data-key": `preset:${p.id}`,
					"aria-pressed": String(s.themeMode !== "off" && s.themePreset === p.id),
					title: p.name,
					onclick: () => set({ themePreset: p.id, palette: p.palette, themeMode: s.themeMode === "off" ? "on" : s.themeMode }),
				},
				h(
					"span",
					{ class: "swatch", style: `background:${p.palette.background}` },
					h("i", { style: `background:${p.palette.sidebar}` }),
					h("i", {}, h("b", { style: `background:${p.palette.surface};box-shadow:0 0 0 1px ${p.palette.border}` })),
					h("i", {}, h("u", { style: `background:${p.palette.link}` })),
				),
				p.name,
			),
		),
	);

	const custom = h(
		"details",
		{ open: s.themePreset === "custom" },
		h("summary", {}, "Customize colors"),
		h(
			"div",
			{ class: "palette-grid" },
			...PALETTE_KEYS.map(({ key, label }) =>
				h(
					"label",
					{},
					h("input", {
						type: "color",
						value: s.palette[key],
						oninput: (e: Event) => {
							// No re-render while dragging, or the picker closes under the cursor.
							s = { ...s, themePreset: "custom", palette: { ...s.palette, [key]: (e.target as HTMLInputElement).value } };
							saveSoon({ themePreset: "custom", palette: s.palette });
						},
					}),
					label,
				),
			),
		),
	);

	const schedule =
		s.themeMode === "schedule" &&
		h(
			"div",
			{ class: "row sub" },
			h("span", {}, "From"),
			h("input", { type: "time", value: s.scheduleStart, onchange: (e: Event) => set({ scheduleStart: (e.target as HTMLInputElement).value }) }),
			h("span", { style: "flex:none" }, "to"),
			h("input", { type: "time", value: s.scheduleEnd, onchange: (e: Event) => set({ scheduleEnd: (e.target as HTMLInputElement).value }) }),
		);

	const font = h(
		"label",
		{ class: "row" },
		h("span", {}, "Font", s.font ? h("small", {}, "Loaded from Google Fonts") : null),
		h(
			"select",
			{ "data-key": "font", onchange: (e: Event) => set({ font: (e.target as HTMLSelectElement).value }) },
			h("option", { value: "", selected: !s.font }, "Canvas default"),
			...FONTS.map((f) => h("option", { value: f, selected: s.font === f }, f)),
		),
	);

	return section(
		"Theme",
		s.themeMode === "off" ? h("p", { class: "hint" }, "Pick a theme to turn it on, or set when it applies up top.") : null,
		schedule || null,
		presets,
		custom,
		font,
		toggle("removeLogo", "Hide sidebar logo"),
		toggle("niceIcons", "Cleaner icons", { hint: "Lucide icons in the sidebar and on course cards" }),
	);
}

function dashboardSection(): El {
	return section(
		"Dashboard",
		toggle("cardGrades", "Grades on course cards"),
		toggle("cardGradesHover", "Only on hover", { sub: true, show: s.cardGrades }),
		toggle("cardTasks", "Upcoming work on cards"),
		h(
			"label",
			{ class: "row sub", hidden: !s.cardTasks },
			h("span", {}, "Items per card"),
			h("input", { type: "number", min: 1, max: 10, value: String(s.cardTasksMax), "data-key": "cardTasksMax", onchange: (e: Event) => set({ cardTasksMax: Math.min(10, Math.max(1, parseInt((e.target as HTMLInputElement).value) || 3)) }) }),
		),
		toggle("cardTasksPastDue", "Include unsubmitted past due", { sub: true, show: s.cardTasks }),
		toggle("hideCompleted", "Hide submitted work", { sub: true, show: s.cardTasks }),
		toggle("relativeDates", "Relative due dates", { sub: true, show: s.cardTasks }),
		toggle("use24h", "24 hour time", { sub: true, show: s.cardTasks && !s.relativeDates }),
		toggle("niceCards", "Refined course cards"),
		toggle("condensedCards", "Condensed cards"),
		toggle("gradientCards", "Gradient card headers"),
		toggle("fullWidth", "Full width layout"),
		toggle("hideFeedback", "Hide recent feedback"),
		h(
			"label",
			{ class: "row" },
			h("span", {}, "Show overdue work", h("small", {}, "On cards and in the To Do list")),
			h(
				"select",
				{ "data-key": "overdueDays", onchange: (e: Event) => set({ overdueDays: Number((e.target as HTMLSelectElement).value) }) },
				...[
					[7, "1 week back"],
					[14, "2 weeks back"],
					[30, "1 month back"],
					[90, "3 months back"],
					[0, "All still owed"],
				].map(([v, label]) => h("option", { value: String(v), selected: s.overdueDays === v }, String(label))),
			),
		),
		toggle("confetti", "Confetti when you finish a task", { hint: "Off if Canvas's own celebrations are off" }),
		toggle("betterTodo", "Better To Do list", { hint: "Grouped by due date, with check-offs and custom tasks saved to Canvas's planner" }),
	);
}

function gradesSection(): El {
	return section(
		"Grades",
		toggle("gpa", "GPA calculator", { hint: "Term history, credits, and your grade scale, all on Canvas's Grades page" }),
		toggle("whatIf", "Goals and what-ifs", { hint: "On each course's grades: what you need for a letter, and where you'd land" }),
		s.gpa && native ? h("p", {}, h("a", { href: `${native.origin}/grades`, target: "_blank" }, "Open Grades")) : null,
	);
}

function filesSection(): El {
	return section(
		"Files",
		toggle("nativePdf", "Open PDFs in the browser's viewer", { hint: "Search, select text, zoom, print. Annotated submissions keep Canvas's viewer." }),
		toggle("darkPdf", "Dark PDFs when themed dark"),
	);
}

// ---------- native canvas settings, via the active tab ----------

let tabId: number | undefined;
let tabUrl: string | undefined;
let native: NativeState | null = null;
let status = "";
let confirmPalette: (typeof CARD_PALETTES)[number] | null = null;

async function ask<T>(req: NativeRequest): Promise<T> {
	const res = await chrome.tabs.sendMessage(tabId!, req);
	if (res && typeof res === "object" && "error" in res) throw new Error((res as { error: string }).error);
	return res as T;
}

async function nativeDo(req: NativeRequest, msg: string) {
	status = msg;
	render();
	try {
		await ask(req);
		status = "Saved to Canvas. Reloading the tab…";
	} catch (e) {
		status = `Canvas said no: ${(e as Error).message}`;
	}
	render();
}

const FLAG_LABELS: [NativeFlag, string][] = [
	["high_contrast", "High contrast UI"],
	["use_dyslexic_font", "Dyslexia friendly font"],
	["underline_all_links", "Underline links"],
	["disable_celebrations", "Disable celebrations"],
];

function canvasSection(): El {
	if (!native) {
		return section("Canvas", h("p", { class: "notice" }, "Open a Canvas tab to change card colors and Canvas's own accessibility settings from here."));
	}
	const n = native;
	return section(
		"Canvas",
		h("p", { class: "hint" }, "These are Canvas's own settings, saved to your account and synced to the mobile app."),
		h("p", { class: "row" }, "Recolor dashboard courses"),
		h(
			"div",
			{ class: "card-palettes" },
			...CARD_PALETTES.map((p) =>
				h(
					"button",
					{ class: "card-palette", "data-key": `palette:${p.id}`, "aria-pressed": String(confirmPalette?.id === p.id), onclick: () => ((confirmPalette = confirmPalette?.id === p.id ? null : p), render()) },
					h("span", {}, p.name),
					h("span", { class: "dots" }, ...p.colors.slice(0, 6).map((c) => h("i", { style: `background:${c}` }))),
				),
			),
		),
		// Recoloring rewrites the account's course colors, so it asks first.
		confirmPalette &&
			h(
				"div",
				{ class: "notice confirm" },
				h("span", {}, `Recolor all dashboard courses ${confirmPalette.name} in Canvas? This changes them everywhere, including the app.`, n.colorBackup ? "" : " Your current colors are saved so you can restore them."),
				h(
					"div",
					{ class: "confirm-actions" },
					h("button", { class: "action", onclick: () => ((confirmPalette = null), render()) }, "Cancel"),
					h("button", { class: "action primary", onclick: () => { const p = confirmPalette!; confirmPalette = null; void nativeDo({ kc: "native:cardColors", colors: p.colors }, `Coloring courses ${p.name}…`); } }, "Recolor"),
				),
			),
		n.colorBackup &&
			h(
				"div",
				{ class: "row" },
				h("span", {}, "Your colors from before", h("small", {}, `Saved ${new Date(n.colorBackup.at).toLocaleDateString()}, ${n.colorBackup.count} courses`)),
				h("button", { class: "action", onclick: () => nativeDo({ kc: "native:restoreColors" }, "Restoring your colors…") }, "Restore"),
			),
		h(
			"label",
			{ class: "row" },
			h("span", {}, "Hide card color overlay"),
			h("input", { type: "checkbox", class: "switch", checked: n.hideOverlays, onchange: (e: Event) => nativeDo({ kc: "native:overlays", hide: (e.target as HTMLInputElement).checked }, "Saving…") }),
		),
		...FLAG_LABELS.filter(([flag]) => flag in n.flags).map(([flag, label]) =>
			h(
				"label",
				{ class: "row" },
				h("span", {}, label),
				h("input", { type: "checkbox", class: "switch", checked: n.flags[flag], onchange: (e: Event) => nativeDo({ kc: "native:flag", flag, on: (e.target as HTMLInputElement).checked }, "Saving…") }),
			),
		),
		h("p", { class: "status" }, status),
	);
}

// ---------- other canvas sites ----------

async function addSite(origin: string) {
	// The request has to be first in the click handler, with no await before
	// it, or Firefox no longer counts it as a user action. Firefox also closes
	// the popup when the prompt opens; the background script finishes the job.
	const extraOrigins = [...new Set([...s.extraOrigins, origin])];
	s = { ...s, extraOrigins };
	const granted = chrome.permissions.request({ origins: [`${origin}/*`] });
	const saved = saveSettings({ extraOrigins });
	if (await granted) {
		await saved;
		await syncSites();
		if (tabId) await chrome.tabs.reload(tabId);
	}
}

async function removeSite(origin: string) {
	const extraOrigins = s.extraOrigins.filter((o) => o !== origin);
	s = { ...s, extraOrigins };
	await saveSettings({ extraOrigins });
	render();
	await chrome.permissions.remove({ origins: [`${origin}/*`] }).catch(() => false);
	await syncSites();
}

function sitesSection(): El {
	let current: string | null = null;
	try {
		const u = new URL(tabUrl ?? "");
		if (u.protocol === "https:" && !u.hostname.endsWith(".instructure.com")) current = u.origin;
	} catch {}
	return section(
		"Sites",
		h("p", { class: "hint" }, "Works on every *.instructure.com Canvas. Schools with their own domain can be added here."),
		...s.extraOrigins.map((o) => h("div", { class: "site" }, h("code", {}, o), h("button", { onclick: () => removeSite(o), title: "Remove" }, "remove"))),
		current && !native && !s.extraOrigins.includes(current)
			? h("p", {}, h("button", { class: "action primary", onclick: () => addSite(current!) }, `Enable on ${new URL(current).hostname}`))
			: null,
	);
}

// ---------- render ----------

function renderNow() {
	const main = document.getElementById("app")!;
	const scroll = main.scrollTop;
	renderMode();
	main.replaceChildren(themeSection(), dashboardSection(), gradesSection(), filesSection(), canvasSection(), sitesSection());
	main.scrollTop = scroll;
}

/** Re-renders keeping keyboard focus on the same control (by its data-key). */
function render() {
	const key = document.activeElement?.getAttribute("data-key");
	renderNow();
	if (key) document.querySelector<HTMLElement>(`[data-key="${CSS.escape(key)}"]`)?.focus();
}

async function init() {
	s = await loadSettings();
	render();
	const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
	tabId = tab?.id;
	tabUrl = tab?.url;
	if (tabId !== undefined) {
		native = await ask<NativeState>({ kc: "native:get" }).catch(() => null);
	}
	render();
	await syncSites().catch(() => {});
}

void init();
