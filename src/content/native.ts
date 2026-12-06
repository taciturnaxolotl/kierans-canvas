import { get, getAll, send } from "./canvas";

/**
 * Canvas already has accessibility and dashboard preferences; the popup flips
 * them through Canvas's API instead of reimplementing them. These follow the
 * user to every device, including the mobile apps.
 */
export const NATIVE_FLAGS = ["high_contrast", "use_dyslexic_font", "underline_all_links", "disable_celebrations"] as const;
export type NativeFlag = (typeof NATIVE_FLAGS)[number];

export type NativeState = {
	origin: string;
	flags: Partial<Record<NativeFlag, boolean>>;
	hideOverlays: boolean;
	/** Course colors from before the extension first recolored them, if it has. */
	colorBackup: { at: number; count: number } | null;
};

export type NativeRequest =
	| { kc: "native:get" }
	| { kc: "native:flag"; flag: NativeFlag; on: boolean }
	| { kc: "native:overlays"; hide: boolean }
	| { kc: "native:cardColors"; colors: string[] }
	| { kc: "native:restoreColors" };

const HEX = /^#?[0-9a-f]{6}$/i;

/** Messages come from our own popup, but the shapes are checked anyway: they turn into account writes. */
export function isNativeRequest(m: unknown): m is NativeRequest {
	if (!m || typeof m !== "object") return false;
	const r = m as Record<string, unknown>;
	switch (r.kc) {
		case "native:get":
		case "native:restoreColors":
			return true;
		case "native:flag":
			return NATIVE_FLAGS.includes(r.flag as NativeFlag) && typeof r.on === "boolean";
		case "native:overlays":
			return typeof r.hide === "boolean";
		case "native:cardColors":
			return Array.isArray(r.colors) && r.colors.length > 0 && r.colors.length <= 32 && r.colors.every((c) => typeof c === "string" && HEX.test(c));
		default:
			return false;
	}
}

type Backup = { at: number; colors: Record<string, string> };
const backupKey = () => `colorBackup:${location.origin}`;

async function readBackup(): Promise<Backup | null> {
	return ((await chrome.storage.local.get(backupKey()))[backupKey()] as Backup | undefined) ?? null;
}

type FeatureInfo = { feature: string; feature_flag?: { state?: string; locked?: boolean } };

async function state(): Promise<NativeState> {
	const [features, enabled, settings, backup] = await Promise.all([
		getAll<FeatureInfo>("/api/v1/users/self/features?per_page=100"),
		get<string[]>("/api/v1/users/self/features/enabled"),
		get<{ hide_dashcard_color_overlays?: boolean }>("/api/v1/users/self/settings"),
		readBackup(),
	]);
	// Only offer what this school actually lets students change.
	const offered = new Set(features.filter((f) => !f.feature_flag?.locked).map((f) => f.feature));
	const flags: Partial<Record<NativeFlag, boolean>> = {};
	for (const f of NATIVE_FLAGS) if (offered.has(f)) flags[f] = enabled.includes(f);
	return {
		origin: location.origin,
		flags,
		hideOverlays: !!settings.hide_dashcard_color_overlays,
		colorBackup: backup ? { at: backup.at, count: Object.keys(backup.colors).length } : null,
	};
}

async function putColor(asset: string, hex: string) {
	await send("PUT", `/api/v1/users/self/colors/${asset}`, { hexcode: hex.replace("#", "") });
}

/**
 * Recolors dashboard courses in dashboard order, cycling through the
 * palette. Before the first recolor, the user's own colors are saved so
 * they can be restored; a recolor that fails partway rolls itself back.
 */
async function cardColors(colors: string[]) {
	const [cards, { custom_colors: current }] = await Promise.all([
		getAll<{ assetString: string }>("/api/v1/dashboard/dashboard_cards"),
		get<{ custom_colors: Record<string, string> }>("/api/v1/users/self/colors"),
	]);
	const before = Object.fromEntries(cards.flatMap((c) => (current[c.assetString] ? [[c.assetString, current[c.assetString]!]] : [])));
	// Keep the oldest backup: "restore" means before the extension ever touched them.
	if (!(await readBackup())) await chrome.storage.local.set({ [backupKey()]: { at: Date.now(), colors: before } satisfies Backup });

	const done: string[] = [];
	try {
		for (const [i, card] of cards.entries()) {
			await putColor(card.assetString, colors[i % colors.length]!);
			done.push(card.assetString);
		}
	} catch (e) {
		for (const asset of done) if (before[asset]) await putColor(asset, before[asset]).catch(() => {});
		throw e;
	} finally {
		sessionStorage.removeItem("kc:cache:colors");
	}
}

async function restoreColors() {
	const backup = await readBackup();
	if (!backup) return;
	for (const [asset, hex] of Object.entries(backup.colors)) await putColor(asset, hex);
	await chrome.storage.local.remove(backupKey());
	sessionStorage.removeItem("kc:cache:colors");
}

/** Canvas renders these preferences server-side, so a reload shows the change. */
const reloadSoon = () => setTimeout(() => location.reload(), 100);

export async function handleNative(req: NativeRequest): Promise<unknown> {
	switch (req.kc) {
		case "native:get":
			return state();
		case "native:flag":
			await send("PUT", `/api/v1/users/self/features/flags/${req.flag}`, { state: req.on ? "on" : "off" });
			break;
		case "native:overlays":
			await send("PUT", "/api/v1/users/self/settings", { hide_dashcard_color_overlays: req.hide });
			break;
		case "native:cardColors":
			await cardColors(req.colors);
			break;
		case "native:restoreColors":
			await restoreColors();
			break;
	}
	reloadSoon();
	return null;
}
