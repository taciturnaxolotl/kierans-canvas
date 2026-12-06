import { isDarkHex, readableOn } from "../shared/color";
import type { Palette } from "../shared/palettes";
import type { Settings } from "../shared/settings";
import { themeActive } from "../shared/time";

const root = document.documentElement;

/** Boolean settings that are pure CSS, exposed as `html[data-kc-*]` switches. */
const CSS_SWITCHES = ["removeLogo", "fullWidth", "condensedCards", "gradientCards", "hideFeedback", "cardGradesHover", "darkPdf", "niceCards"] as const;

const kebab = (s: string) => s.replace(/[A-Z]/g, (c) => "-" + c.toLowerCase());

const systemDark = matchMedia("(prefers-color-scheme: dark)");

export function isThemeActive(s: Settings): boolean {
	return themeActive(s.themeMode, { now: new Date(), systemDark: systemDark.matches, start: s.scheduleStart, end: s.scheduleEnd });
}

function paletteVars(p: Palette): Record<string, string> {
	return {
		"--kc-background": p.background,
		"--kc-surface": p.surface,
		"--kc-elevated": p.elevated,
		"--kc-text": p.text,
		"--kc-text-muted": p.textMuted,
		"--kc-border": p.border,
		"--kc-link": p.link,
		"--kc-on-link": readableOn(p.link),
		"--kc-sidebar": p.sidebar,
		"--kc-sidebar-text": p.sidebarText,
	};
}

let fontLink: HTMLLinkElement | null = null;

function applyFont(font: string) {
	if (!font) {
		fontLink?.remove();
		fontLink = null;
		root.style.removeProperty("--kc-font");
		root.removeAttribute("data-kc-font");
		return;
	}
	const href = `https://fonts.googleapis.com/css2?family=${encodeURIComponent(font)}:wght@400;500;600;700&display=swap`;
	if (fontLink?.href !== href) {
		fontLink?.remove();
		fontLink = document.createElement("link");
		fontLink.rel = "stylesheet";
		fontLink.href = href;
		(document.head ?? root).append(fontLink);
	}
	root.style.setProperty("--kc-font", `"${font}"`);
	root.setAttribute("data-kc-font", "");
}

/** Applies every CSS-level setting. Cheap and synchronous, safe to call often. */
export function applyTheme(s: Settings): boolean {
	const active = isThemeActive(s);
	for (const [k, v] of Object.entries(paletteVars(s.palette))) {
		if (active) root.style.setProperty(k, v);
		else root.style.removeProperty(k);
	}
	if (active) root.setAttribute("data-kc-theme", isDarkHex(s.palette.background) ? "dark" : "light");
	else root.removeAttribute("data-kc-theme");
	for (const key of CSS_SWITCHES) root.toggleAttribute(`data-kc-${kebab(key)}`, Boolean(s[key]));
	applyFont(s.font);
	return active;
}

/** Re-evaluates system and scheduled modes as the world changes under us. */
export function watchThemeTriggers(get: () => Settings, onFlip: () => void) {
	let last = isThemeActive(get());
	const check = () => {
		const now = isThemeActive(get());
		if (now !== last) {
			last = now;
			onFlip();
		}
	};
	systemDark.addEventListener("change", check);
	setInterval(check, 30_000);
}
