import { h } from "./dom";

export type ProgressCourse = { id: string; label: string; color: string; done: number; total: number };

/** One ring per course, laid out from the outside in, with a gutter between colors. */
export function ringLayout(count: number) {
	const n = Math.max(1, Math.floor(count) || 1);
	const inner = n === 1 ? 80 : 65;
	const band = (150 - inner) / n;
	const gutter = Math.min(n > 4 ? 5 : 7, band / 3);
	return { inner, band, stroke: band - gutter };
}

const ns = "http://www.w3.org/2000/svg";

function svg<K extends keyof SVGElementTagNameMap>(tag: K, attrs: Record<string, string | number>): SVGElementTagNameMap[K] {
	const el = document.createElementNS(ns, tag);
	for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, String(v));
	return el;
}

/** The completion chart at the top of To Do. Course colors fill as work is checked off. */
export function progressWidget(courses: ProgressCourse[]): HTMLElement {
	const total = courses.reduce((sum, c) => sum + c.total, 0);
	const done = courses.reduce((sum, c) => sum + c.done, 0);
	const pct = total ? Math.round((done / total) * 100) : 100;
	const descrip = `${done}/${total} tasks complete, ${pct}%. ${courses.map((c) => `${c.label}: ${c.done}/${c.total}`).join(". ")}`;
	const box = h("div", { class: "kc-progress", role: "img", "aria-label": descrip });
	const chart = svg("svg", { viewBox: "0 0 300 300", "aria-hidden": "true" });
	const { inner, band, stroke } = ringLayout(courses.length);
	const rings = courses.length ? courses : [{ id: "done", label: "Nothing due", color: "var(--kc-t-accent)", done: 1, total: 1 }];

	for (const [i, course] of rings.entries()) {
		const r = inner + band * (rings.length - i) - band / 2;
		const c = 2 * Math.PI * r;
		const progress = course.total ? Math.max(0, Math.min(1, course.done / course.total)) : 1;
		const group = svg("g", {});
		group.append(svg("title", {}));
		group.firstElementChild!.textContent = `${course.label}: ${course.done}/${course.total} complete`;
		group.append(
			svg("circle", { cx: 150, cy: 150, r, fill: "none", stroke: "var(--kc-t-surface)", "stroke-width": stroke, "stroke-linecap": "round" }),
			svg("circle", { cx: 150, cy: 150, r, fill: "none", stroke: course.color, "stroke-width": stroke, "stroke-linecap": "round", opacity: 0.33 }),
			svg("circle", { class: "kc-progress-fill", cx: 150, cy: 150, r, fill: "none", stroke: course.color, "stroke-width": stroke, "stroke-linecap": "round", "stroke-dasharray": c, "stroke-dashoffset": c * (1 - progress) }),
		);
		chart.append(group);
	}
	box.append(chart, h("div", { class: "kc-progress-center" }, h("strong", {}, `${pct}%`), h("span", {}, `${done}/${total}`)));
	return box;
}
