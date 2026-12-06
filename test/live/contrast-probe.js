// Paste-able page probe for theme QA (run via the browser harness, not bun).
// Flags text whose contrast against its real background is poor, and large
// light surfaces left over in a dark theme. Returns the worst offenders.
(() => {
	const parse = (s) => {
		const m = /rgba?\(([\d.]+)[, ]+([\d.]+)[, ]+([\d.]+)(?:[, /]+([\d.]+%?))?/.exec(s);
		if (!m) return null;
		const a = m[4] === undefined ? 1 : m[4].endsWith("%") ? parseFloat(m[4]) / 100 : +m[4];
		return [+m[1], +m[2], +m[3], a];
	};
	const lum = ([r, g, b]) => {
		const f = (v) => ((v /= 255) <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
		return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
	};
	const ratio = (a, b) => {
		const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p);
		return (x + 0.05) / (y + 0.05);
	};
	const bgOf = (el) => {
		for (let e = el; e; e = e.parentElement) {
			const cs = getComputedStyle(e);
			if (cs.backgroundImage !== "none" && !cs.backgroundImage.startsWith("linear-gradient(transparent")) return null; // image: can't judge
			const c = parse(cs.backgroundColor);
			if (c && c[3] > 0.5) return c;
		}
		return parse(getComputedStyle(document.documentElement).backgroundColor) ?? [255, 255, 255, 1];
	};
	const label = (e) => {
		const id = e.id ? "#" + e.id : "";
		const cls = String(e.className?.baseVal ?? e.className).trim().split(/\s+/).filter((c) => c && !/^css-/.test(c)).slice(0, 2).join(".");
		return `${e.tagName.toLowerCase()}${id}${cls ? "." + cls : ""}`;
	};
	const visible = (e) => {
		const r = e.getBoundingClientRect();
		if (r.width < 4 || r.height < 4 || r.bottom < 0 || r.top > innerHeight * 3) return false;
		const cs = getComputedStyle(e);
		return cs.visibility !== "hidden" && cs.display !== "none" && +cs.opacity > 0.05;
	};
	const dark = document.documentElement.getAttribute("data-kc-theme") === "dark";
	const text = [];
	const surfaces = [];
	for (const e of document.body.querySelectorAll("*")) {
		if (e.closest("svg, .ic-DashboardCard__header_image, iframe, .screenreader-only, [aria-hidden=true]")) continue;
		if (!visible(e)) continue;
		const hasText = [...e.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim().length > 1);
		if (hasText) {
			const fg = parse(getComputedStyle(e).color);
			const bg = bgOf(e);
			if (fg && bg) {
				const cr = ratio(fg, bg);
				if (cr < 3) text.push({ el: label(e), cr: +cr.toFixed(2), text: e.textContent.trim().slice(0, 30) });
			}
		}
		if (dark) {
			const c = parse(getComputedStyle(e).backgroundColor);
			const r = e.getBoundingClientRect();
			if (c && c[3] > 0.5 && lum(c) > 0.6 && r.width * r.height > 2500) surfaces.push({ el: label(e), size: `${r.width | 0}x${r.height | 0}`, bg: getComputedStyle(e).backgroundColor });
		}
	}
	const top = (arr, k) => {
		const seen = new Map();
		for (const x of arr) seen.set(x.el, (seen.get(x.el) ?? 0) + 1);
		return [...seen].sort((a, b) => b[1] - a[1]).slice(0, k).map(([el, n]) => `${n}× ${el} ${JSON.stringify(arr.find((x) => x.el === el)).slice(0, 110)}`);
	};
	return { path: location.pathname, theme: document.documentElement.getAttribute("data-kc-theme"), lowContrast: text.length, lightSurfaces: surfaces.length, worstText: top(text, 8), worstSurfaces: top(surfaces, 6) };
})();
