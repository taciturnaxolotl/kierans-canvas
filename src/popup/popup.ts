import { CARD_PALETTES, FONTS, PALETTE_KEYS, THEME_PRESETS } from "../shared/palettes";
import { DEFAULTS, loadSettings, saveSettings, type SettingKey, type Settings, type ThemeMode } from "../shared/settings";
import type { NativeFlag, NativeRequest, NativeState } from "../content/native";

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

const MODES: [ThemeMode, string, string][] = [
	["off", "Off", "Leave Canvas as your school styled it"],
	["on", "On", "Always use the selected theme"],
	["system", "System", "Use the selected theme when your device is in dark mode"],
];

function renderMode() {
	const el = document.getElementById("mode")!;
	el.replaceChildren(
		...MODES.map(([mode, label, title]) =>
			h("button", { role: "radio", "data-key": `mode:${mode}`, title, "aria-checked": String(s.themeMode === mode), onclick: () => set({ themeMode: mode }) }, label),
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
		presets,
		custom,
		font,
		toggle("removeLogo", "Hide sidebar logo"),
		toggle("niceIcons", "Cleaner Icons"),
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
		toggle("niceCards", "Superior Course Cards"),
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
		toggle("confetti", "Confetti when you finish a task"),
		toggle("betterTodo", "Optimum Todo List"),
		toggle("todoRings", "Progress rings", { sub: true, show: s.betterTodo }),
	);
}

function gradesSection(): El {
	return section(
		"Grades",
		toggle("gpa", "GPA calculator", { hint: "On the Grades page" }),
		toggle("whatIf", "What-if calculator", { hint: "On each course's Grades page" }),
		s.gpa && session ? h("p", {}, h("a", { href: `${session.state.origin}/grades`, target: "_blank" }, "Open Grades")) : null,
	);
}

function filesSection(): El {
	return section(
		"Files",
		toggle("nativePdf", "Open PDFs in the browser's viewer"),
		toggle("darkPdf", "Dark PDFs when themed dark"),
	);
}

// ---------- native canvas settings, via the active tab ----------

/** The active Canvas tab and its account state travel together: one implies the other. */
let session: { tabId: number; state: NativeState } | null = null;
let status = "";
let confirmPalette: (typeof CARD_PALETTES)[number] | null = null;

/** Sends one native request to `tabId` and unwraps the content script's
 * error envelope, so a failed account read is an exception, not state. */
async function ask<T>(tabId: number, req: NativeRequest): Promise<T> {
	const res = await chrome.tabs.sendMessage(tabId, req);
	if (res && typeof res === "object" && "error" in res) throw new Error((res as { error: string }).error);
	return res as T;
}

let nativeBusy = false;

async function nativeDo(req: NativeRequest, msg: string) {
	if (nativeBusy || !session) return;
	const tabId = session.tabId;
	nativeBusy = true;
	// Keep the switch where the user just put it while the write is in flight.
	const before = session.state;
	if (req.kc === "native:flag") session = { ...session, state: { ...before, flags: { ...before.flags, [req.flag]: req.on } } };
	else if (req.kc === "native:overlays") session = { ...session, state: { ...before, hideOverlays: req.hide } };
	status = msg;
	render();
	let saved = false;
	try {
		// The content script answers writes with the account's state, so this is
		// authoritative (and picks up a new color backup) without a second round trip.
		const fresh = await ask<NativeState | null>(tabId, req);
		if (fresh) session = { ...session, state: fresh };
		saved = true;
		status = "Saved to Canvas. Reloading the tab…";
	} catch (e) {
		session = { ...session, state: before };
		status = `Couldn't save to Canvas: ${(e as Error).message}`;
	}
	nativeBusy = false;
	render();
	// Reload from here, once the reply has arrived: reloading the receiver can
	// cut off the answer on some browsers, which made success look like failure.
	if (saved) void chrome.tabs.reload(tabId).catch(() => {
		status = "Saved to Canvas. Reload the tab to see it.";
		render();
	});
}

const FLAG_LABELS: [NativeFlag, string][] = [
	["high_contrast", "High contrast UI"],
	["use_dyslexic_font", "Dyslexia friendly font"],
	["underline_all_links", "Underline links"],
	["disable_celebrations", "Disable celebrations"],
];

function canvasSection(): El {
	if (!session) {
		return section("Canvas account", h("p", { class: "notice" }, "Open a Canvas tab to manage its colors and accessibility options."));
	}
	const n = session.state;
	const flags = FLAG_LABELS.filter(([flag]) => flag in n.flags).map(([flag, label]) =>
		h(
			"label",
			{ class: "row" },
			h("span", {}, label),
			h("input", { type: "checkbox", class: "switch", "data-key": `native:${flag}`, disabled: nativeBusy, checked: n.flags[flag] ?? false, onchange: (e: Event) => nativeDo({ kc: "native:flag", flag, on: (e.target as HTMLInputElement).checked }, "Saving…") }),
		),
	);
	return section(
		"Canvas account",
		h("p", { class: "hint" }, "Saved to your Canvas account, on every device. Changing one reloads the open tab."),
		h("h3", { class: "subhead" }, "Course colors"),
		h(
			"div",
			{ class: "card-palettes" },
			...CARD_PALETTES.map((p) =>
				h(
					"button",
					{ class: "card-palette", "data-key": `palette:${p.id}`, disabled: nativeBusy, "aria-pressed": String(confirmPalette?.id === p.id), onclick: () => ((confirmPalette = confirmPalette?.id === p.id ? null : p), render()) },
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
					h("button", { class: "action primary", disabled: nativeBusy, onclick: () => { const p = confirmPalette!; confirmPalette = null; void nativeDo({ kc: "native:cardColors", colors: p.colors }, `Coloring courses ${p.name}…`); } }, "Recolor"),
				),
			),
		n.colorBackup &&
			h(
				"div",
				{ class: "row" },
				h("span", {}, "Your colors from before", h("small", {}, `Saved ${new Date(n.colorBackup.at).toLocaleDateString()}, ${n.colorBackup.count} courses`)),
				h("button", { class: "action", disabled: nativeBusy, onclick: () => nativeDo({ kc: "native:restoreColors" }, "Restoring your colors…") }, "Restore"),
			),
		h(
			"label",
			{ class: "row" },
			h("span", {}, "Hide card color overlay"),
			h("input", { type: "checkbox", class: "switch", "data-key": "native:overlays", disabled: nativeBusy, checked: n.hideOverlays, onchange: (e: Event) => nativeDo({ kc: "native:overlays", hide: (e.target as HTMLInputElement).checked }, "Saving…") }),
		),
		flags.length ? h("h3", { class: "subhead" }, "Accessibility") : null,
		...flags,
		h("p", { class: "status", role: "status", "aria-live": "polite" }, status),
	);
}

// ---------- render ----------

function renderNow() {
	const main = document.getElementById("app")!;
	const scroll = main.scrollTop;
	renderMode();
	main.replaceChildren(themeSection(), dashboardSection(), gradesSection(), filesSection(), canvasSection());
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
	if (tab?.id !== undefined) {
		// Through ask(): a failed account read is an error reply, not state.
		const state = await ask<NativeState>(tab.id, { kc: "native:get" }).catch(() => null);
		if (state) session = { tabId: tab.id, state };
	}
	render();
}

void init();
