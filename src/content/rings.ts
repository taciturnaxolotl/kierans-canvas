import type { PeriodStat } from "./planner-item";
import { h, svg } from "./dom";

/**
 * Ring layout: the outermost stroke's outer edge sits at 150, and each ring
 * steps inward by one band, leaving a gutter inside each stroke.
 */
/** @param count courses to ring; at least 1 (the caller owns the empty case). */
export function ringGeometry(count: number): { radii: number[]; stroke: number } {
	const inner = count === 1 ? 80 : 65;
	const band = (150 - inner) / Math.max(1, count);
	const stroke = band - Math.min(count > 4 ? 5 : 7, band / 3);
	// Index 0 is the outermost ring.
	const radii = Array.from({ length: count }, (_, i) => 150 - band / 2 - band * i);
	return { radii, stroke };
}

/**
 * The completion chart at the top of To Do. One ring per course, laid out
 * from the outside in; the caller owns the empty case and passes nothing
 * at all rather than a fake course.
 */
export function progressWidget(courses: PeriodStat[]): HTMLElement {
	const total = courses.reduce((sum, c) => sum + c.total, 0);
	const done = courses.reduce((sum, c) => sum + c.done, 0);
	const pct = Math.round((done / total) * 100);
	const descrip = `${done}/${total} tasks complete, ${pct}%. ${courses.map((c) => `${c.label}: ${c.done}/${c.total}`).join(". ")}`;
	const { radii, stroke } = ringGeometry(courses.length);
	const box = h("div", { class: "kc-progress", role: "img", "aria-label": descrip });
	const chart = svg("svg", { viewBox: "0 0 300 300", "aria-hidden": "true" });
	const shared = { cx: 150, cy: 150, "stroke-width": stroke };

	for (const [i, course] of courses.entries()) {
		const r = radii[i]!;
		const progress = course.done / course.total;
		// pathLength=1 reads the dash math in whole arcs: dasharray 1, offset 1-progress.
		chart.append(
			svg(
				"g",
				{ style: `--kc-c:${course.color}` },
				svg("title", {}, `${course.label}: ${course.done}/${course.total} complete`),
				svg("circle", { class: "kc-progress-track", ...shared, r }),
				svg("circle", { class: "kc-progress-tint", ...shared, r }),
				svg("circle", { class: "kc-progress-fill", ...shared, r, pathLength: "1", "stroke-dasharray": "1", "stroke-dashoffset": 1 - progress }),
			),
		);
	}
	box.append(chart, h("div", { class: "kc-progress-center" }, h("strong", {}, `${pct}%`), h("span", {}, `${done}/${total}`)));
	return box;
}
