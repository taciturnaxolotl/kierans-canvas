import { DEFAULTS, loadSettings, normalizeSettings, onSettingsChanged, saveSettings, type Settings } from "../shared/settings";
import { dashboard } from "./dashboard";
import { path, ready, type Feature } from "./dom";
import { gpaPage } from "./gpa";
import { gradeGoals } from "./whatif";
import { handleNative, isNativeRequest } from "./native";
import { niceIcons } from "./niceicons";
import { nativePdf } from "./pdf";
import { startRecolor, stopRecolor } from "./recolor";
import css from "./styles.css" with { type: "text" };
import { applyTheme, watchThemeTriggers } from "./theme";
import { holdSpace } from "./holds";
import { setConfettiSetting } from "./planner-ui";
import { betterTodo } from "./todo";

/**
 * The few settings first paint needs, mirrored into this origin's
 * localStorage so the theme applies synchronously at document_start, before
 * Canvas paints white. Only appearance: this storage is readable by any
 * script on the page and outlives the extension, so nothing personal (GPA
 * credits, grades) goes here. Its presence also marks a Canvas we have seen.
 */
const BOOT_KEY = "kc:boot";
const BOOT_FIELDS = ["themeMode", "palette", "font", "removeLogo", "fullWidth", "condensedCards", "gradientCards", "hideFeedback", "cardGradesHover", "darkPdf", "niceCards"] as const;

function writeBoot(s: Settings) {
	try {
		localStorage.setItem(BOOT_KEY, JSON.stringify(Object.fromEntries(BOOT_FIELDS.map((k) => [k, s[k]]))));
	} catch {}
}

type FeatureDef = {
	when: (s: Settings) => boolean;
	start: (get: () => Settings) => Feature | Promise<Feature>;
	/**
	 * Starts while the page is still loading, on a Canvas we have seen, so
	 * its data is in hand before Canvas first draws the spot it fills. Must
	 * not need <body> until the DOM it waits for exists.
	 */
	early?: boolean;
};

const FEATURES: Record<string, FeatureDef> = {
	dashboard: { when: (s) => (s.cardGrades || s.cardTasks || s.niceCards) && (path() === "/" || path() === "/dashboard"), start: dashboard, early: true },
	todo: { when: (s) => s.betterTodo, start: betterTodo, early: true },
	gpa: { when: (s) => s.gpa && path() === "/grades", start: gpaPage },
	whatIf: { when: (s) => s.whatIf && /^\/courses\/\d+\/grades(\/\d+)?$/.test(path()), start: gradeGoals },
	pdf: { when: (s) => s.nativePdf, start: nativePdf },
	icons: { when: (s) => s.niceIcons, start: niceIcons },
};

const isFrame = window !== window.top;
let settings: Settings = DEFAULTS;
const get = () => settings;
const running = new Map<string, Promise<Feature>>();
setConfettiSetting(() => settings.confetti);

function readBoot(): Settings | null {
	try {
		const raw = localStorage.getItem(BOOT_KEY);
		return raw ? normalizeSettings({ ...DEFAULTS, ...JSON.parse(raw) }) : null;
	} catch {
		return null;
	}
}

let styleEl: HTMLStyleElement | null = null;
function injectStyle() {
	if (styleEl) return;
	styleEl = document.createElement("style");
	styleEl.id = "kierans-canvas";
	styleEl.textContent = css;
	(document.head ?? document.documentElement).append(styleEl);
}

function start(name: string, def: FeatureDef) {
	// A feature that fails to start is logged and forgotten, so the next sync can retry it.
	const started = Promise.resolve()
		.then(() => def.start(get))
		.catch((e) => {
			console.warn(`[kierans-canvas] ${name} failed to start`, e);
			if (running.get(name) === started) running.delete(name);
			return { stop() {} } satisfies Feature;
		});
	running.set(name, started);
}

function sync() {
	const themed = applyTheme(settings);
	if (themed && document.body) startRecolor();
	else stopRecolor();
	if (isFrame) return;

	for (const [name, def] of Object.entries(FEATURES)) {
		const want = def.when(settings);
		const current = running.get(name);
		if (want && !current) start(name, def);
		else if (!want && current) {
			running.delete(name);
			void current.then((f) => f.stop());
		} else if (want && current) void current.then((f) => f.update?.());
	}
}

const isCanvas = () => !!document.querySelector("#application.ic-app, body.ic-app, #application");

async function main() {
	const boot = readBoot();
	if (boot) {
		settings = boot;
		injectStyle();
		applyTheme(settings);
		if (!isFrame) holdSpace();
	}

	// Listen before loading: a change that lands mid-load is kept and replayed
	// over whatever the (possibly older) load returns.
	let started = false;
	let early: Partial<Settings> = {};
	onSettingsChanged((patch) => {
		settings = { ...settings, ...patch };
		if (!started) {
			early = { ...early, ...patch };
			return;
		}
		writeBoot(settings);
		sync();
	});

	settings = { ...(await loadSettings()), ...early };
	if (boot && !isFrame) for (const [name, def] of Object.entries(FEATURES)) if (def.early && def.when(settings)) start(name, def);
	await ready();

	if (isFrame ? !boot : !isCanvas()) {
		for (const f of running.values()) void f.then((f) => f.stop());
		running.clear();
		styleEl?.remove();
		document.documentElement.removeAttribute("data-kc-theme");
		if (!isFrame) localStorage.removeItem(BOOT_KEY);
		return;
	}

	injectStyle();
	if (!isFrame) holdSpace();
	settings = { ...settings, ...early };
	writeBoot(settings);
	started = true;
	sync();
	watchThemeTriggers(get, sync);

	if (process.env.KC_DEV && !isFrame) {
		// Lets a test harness drive settings from the page: postMessage({ kcDev: patch }).
		window.addEventListener("message", (e) => {
			if (e.source === window && e.data?.kcDev) void saveSettings(e.data.kcDev);
		});
		document.documentElement.setAttribute("data-kc-dev", "");
		setInterval(() => chrome.runtime.sendMessage({ kc: "dev:check" }).catch(() => {}), 1000);
	}

	if (!isFrame) {
		chrome.runtime.onMessage.addListener((msg: unknown, sender, reply) => {
			// Only our own popup, and only well-formed requests: these become account writes.
			if (sender.id !== chrome.runtime.id || !isNativeRequest(msg)) return;
			handleNative(msg).then(reply, (e) => reply({ error: String(e) }));
			return true;
		});
	}
}

void main();
