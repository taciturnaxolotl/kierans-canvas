export type RGBA = { r: number; g: number; b: number; a: number };

const RGB_RE = /rgba?\(\s*([\d.]+)[\s,]+([\d.]+)[\s,]+([\d.]+)(?:[\s,/]+([\d.]+%?))?\s*\)/;

/** Parses the `rgb()`/`rgba()` strings that getComputedStyle returns, plus hex. */
export function parseColor(input: string): RGBA | null {
	const s = input.trim();
	if (s.startsWith("#")) return parseHex(s);
	const m = RGB_RE.exec(s);
	if (!m) return null;
	let a = 1;
	if (m[4] !== undefined) a = m[4].endsWith("%") ? parseFloat(m[4]) / 100 : parseFloat(m[4]);
	return { r: +m[1]!, g: +m[2]!, b: +m[3]!, a };
}

export function parseHex(hex: string): RGBA | null {
	let h = hex.replace("#", "");
	if (h.length === 3 || h.length === 4) h = [...h].map((c) => c + c).join("");
	if (h.length !== 6 && h.length !== 8) return null;
	const n = parseInt(h, 16);
	if (Number.isNaN(n)) return null;
	if (h.length === 8) return { r: (n >>> 24) & 255, g: (n >>> 16) & 255, b: (n >>> 8) & 255, a: (n & 255) / 255 };
	return { r: (n >> 16) & 255, g: (n >> 8) & 255, b: n & 255, a: 1 };
}

export function toHex({ r, g, b }: RGBA): string {
	return "#" + [r, g, b].map((v) => Math.round(v).toString(16).padStart(2, "0")).join("");
}

/** WCAG relative luminance, 0 (black) to 1 (white). */
export function luminance({ r, g, b }: RGBA): number {
	const lin = (v: number) => {
		const c = v / 255;
		return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
	};
	return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
}

/** How far from gray a color is, 0 to 1. Canvas chrome is gray; content colors are not. */
export function chroma({ r, g, b }: RGBA): number {
	return (Math.max(r, g, b) - Math.min(r, g, b)) / 255;
}

export function mix(a: RGBA, b: RGBA, t: number): RGBA {
	return {
		r: a.r + (b.r - a.r) * t,
		g: a.g + (b.g - a.g) * t,
		b: a.b + (b.b - a.b) * t,
		a: a.a + (b.a - a.a) * t,
	};
}

/**
 * Black or white, whichever has more contrast on the given background. The
 * two tie at a luminance of about 0.18, far darker than the midpoint feels.
 */
export function readableOn(bg: string): string {
	const c = parseHex(bg);
	if (!c) return "#000000";
	const L = luminance(c);
	return (L + 0.05) / 0.05 >= 1.05 / (L + 0.05) ? "#000000" : "#ffffff";
}

/** Mixes a color toward white until it reads on a dark background. */
export function liftForDark(c: RGBA, minLuminance = 0.3): RGBA {
	const white: RGBA = { r: 255, g: 255, b: 255, a: c.a };
	let t = 0;
	let out = c;
	while (luminance(out) < minLuminance && t < 1) {
		t += 0.05;
		out = mix(c, white, t);
	}
	return out;
}

export function isDarkHex(hex: string): boolean {
	const c = parseHex(hex);
	return !!c && luminance(c) < 0.2;
}
