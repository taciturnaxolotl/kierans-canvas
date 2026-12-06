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
	flags: Record<NativeFlag, boolean>;
	hideOverlays: boolean;
};

export type NativeRequest =
	| { kc: "native:get" }
	| { kc: "native:flag"; flag: NativeFlag; on: boolean }
	| { kc: "native:overlays"; hide: boolean }
	| { kc: "native:cardColors"; colors: string[] };

async function state(): Promise<NativeState> {
	const [enabled, settings] = await Promise.all([get<string[]>("/api/v1/users/self/features/enabled"), get<{ hide_dashcard_color_overlays?: boolean }>("/api/v1/users/self/settings")]);
	const flags = Object.fromEntries(NATIVE_FLAGS.map((f) => [f, enabled.includes(f)])) as Record<NativeFlag, boolean>;
	return { origin: location.origin, flags, hideOverlays: !!settings.hide_dashcard_color_overlays };
}

/** Recolors dashboard courses in their dashboard order, cycling through the palette. */
async function cardColors(colors: string[]) {
	const cards = await getAll<{ assetString: string }>("/api/v1/dashboard/dashboard_cards");
	for (const [i, card] of cards.entries()) {
		await send("PUT", `/api/v1/users/self/colors/${card.assetString}`, { hexcode: colors[i % colors.length] });
	}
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
	}
	reloadSoon();
	return null;
}
