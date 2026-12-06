import { DEFAULTS, loadSettings, onSettingsChanged, saveSettings, type Settings } from "../shared/settings";
import { dashboard } from "./dashboard";
import { path, ready, type Feature } from "./dom";
import { gpaPage } from "./gpa";
import { handleNative, type NativeRequest } from "./native";
import { niceIcons } from "./niceicons";
import { nativePdf } from "./pdf";
import { startRecolor, stopRecolor } from "./recolor";
import css from "./styles.css" with { type: "text" };
import { applyTheme, watchThemeTriggers } from "./theme";
import { betterTodo } from "./todo";

/**
 * Settings mirrored into this origin's localStorage, so the theme can be
 * applied synchronously at document_start, before Canvas paints white.
 * Its presence also records that this origin is a Canvas we have seen.
 */
const BOOT_KEY = "kc:boot";

type FeatureDef = {
	when: (s: Settings) => boolean;
	start: (get: () => Settings) => Feature | Promise<Feature>;
};

const FEATURES: Record<string, FeatureDef> = {
	dashboard: { when: (s) => (s.cardGrades || s.cardTasks || s.niceCards) && (path() === "/" || path() === "/dashboard"), start: dashboard },
	todo: { when: (s) => s.betterTodo, start: betterTodo },
	gpa: { when: (s) => s.gpa && path() === "/grades", start: gpaPage },
	pdf: { when: (s) => s.nativePdf, start: nativePdf },
	icons: { when: (s) => s.niceIcons, start: niceIcons },
};

const isFrame = window !== window.top;
let settings: Settings = DEFAULTS;
const get = () => settings;
const running = new Map<string, Promise<Feature>>();

function readBoot(): Settings | null {
	try {
		const raw = localStorage.getItem(BOOT_KEY);
		return raw ? { ...DEFAULTS, ...JSON.parse(raw) } : null;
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

function sync() {
	const themed = applyTheme(settings);
	if (themed && document.body) startRecolor();
	else stopRecolor();
	if (isFrame) return;

	for (const [name, def] of Object.entries(FEATURES)) {
		const want = def.when(settings);
		const current = running.get(name);
		if (want && !current) running.set(name, Promise.resolve(def.start(get)));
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
	}

	settings = await loadSettings();
	await ready();

	if (isFrame ? !boot : !isCanvas()) {
		styleEl?.remove();
		document.documentElement.removeAttribute("data-kc-theme");
		if (!isFrame) localStorage.removeItem(BOOT_KEY);
		return;
	}

	injectStyle();
	localStorage.setItem(BOOT_KEY, JSON.stringify(settings));
	sync();

	onSettingsChanged((patch) => {
		settings = { ...settings, ...patch };
		localStorage.setItem(BOOT_KEY, JSON.stringify(settings));
		sync();
	});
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
		chrome.runtime.onMessage.addListener((msg: NativeRequest | { kc: "ping" }, _sender, reply) => {
			if (msg?.kc === "ping") {
				reply({ canvas: true, origin: location.origin });
				return;
			}
			if (typeof msg?.kc === "string" && msg.kc.startsWith("native:")) {
				handleNative(msg as NativeRequest).then(reply, (e) => reply({ error: String(e) }));
				return true;
			}
		});
	}
}

void main();
