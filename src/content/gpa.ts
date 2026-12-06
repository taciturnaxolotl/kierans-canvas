import { defaultCredits, gradeFor, termHistory, type GpaCourse, type TermGpa } from "../shared/gpa";
import { DEFAULT_GPA_SCALE, saveSettings, type GradeStep, type Settings } from "../shared/settings";
import { allCourses, courseIdFrom, gpaGrade, isPast, type Course } from "./canvas";
import { h, keepFocus, type Feature } from "./dom";
import { inBatches, isRealTerm, readSyllabusCache, resolveGrade, scoredAssignments, syllabusFacts, type Facts, type Resolved } from "./grading";

type CreditSource = "you" | "syllabus" | "guess";

type Row = Resolved & {
	course: Course;
	credits: number;
	source: CreditSource;
};

type TermGroup = { key: string; name: string; start: number; rows: Row[] };

// ---------- shaping ----------

function shortTerm(name: string): string {
	const year = /\b(?:19|20)(\d\d)\b/.exec(name)?.[1];
	const season = /\b(fall|spring|summer|winter|autumn)\b/i.exec(name)?.[1];
	if (season && year) return `${season[0]!.toUpperCase()}${season.slice(1).toLowerCase()} '${year}`;
	return name.length > 10 ? `${name.slice(0, 9)}…` : name;
}

function groupTerms(courses: Course[], s: Settings, facts: Facts): TermGroup[] {
	const groups = new Map<string, TermGroup>();
	for (const course of courses) {
		const id = String(course.id);
		const real = isRealTerm(course);
		const key = real ? String(course.term!.id) : "other";
		const group = groups.get(key) ?? { key, name: real ? course.term!.name : "Other courses", start: real ? Date.parse(course.term!.start_at!) : Infinity, rows: [] };
		const syllabus = facts.syllabus[id];
		const resolved = resolveGrade(course, s, facts);

		const own = s.gpaCredits[id];
		const [credits, source]: [number, CreditSource] =
			own !== undefined ? [own, "you"] : syllabus?.credits != null ? [syllabus.credits, "syllabus"] : [real ? defaultCredits(course.course_code) : 0, "guess"];

		group.rows.push({ course, ...resolved, credits, source });
		groups.set(key, group);
	}
	for (const g of groups.values()) g.rows.sort((a, b) => a.course.course_code.localeCompare(b.course.course_code));
	return [...groups.values()].sort((a, b) => a.start - b.start);
}

const asGpa = (r: Row): GpaCourse => ({ score: r.grade?.score ?? null, letter: r.letter, credits: r.credits, cutoffs: r.cutoffs });
const fmt = (n: number | null | undefined) => (n == null ? "--" : n.toFixed(2));
const fmtCredits = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(1));
const fmtPct = (n: number) => `${Math.round(n * 100) / 100}%`;

// ---------- scales ----------

const SCALE_PRESETS: { name: string; steps: GradeStep[] }[] = [
	{ name: "4.0 with +/-", steps: DEFAULT_GPA_SCALE },
	{
		name: "4.0, whole letters",
		steps: [
			{ letter: "A", min: 90, points: 4 },
			{ letter: "B", min: 80, points: 3 },
			{ letter: "C", min: 70, points: 2 },
			{ letter: "D", min: 60, points: 1 },
			{ letter: "F", min: 0, points: 0 },
		],
	},
	{ name: "4.0 with A+ (A+ is 4.0)", steps: [{ letter: "A+", min: 97, points: 4 }, ...DEFAULT_GPA_SCALE] },
	{ name: "4.33 with A+", steps: [{ letter: "A+", min: 97, points: 4.33 }, ...DEFAULT_GPA_SCALE.map((s) => (s.letter === "A" ? { ...s, points: 4 } : s))] },
];

const sameScale = (a: GradeStep[], b: GradeStep[]) => JSON.stringify(a) === JSON.stringify(b);

function scaleEditor(s: Settings): HTMLElement {
	const scale = s.gpaScale;
	const save = (next: GradeStep[]) => void saveSettings({ gpaScale: next });
	const edit = (i: number, field: "letter" | "min" | "points", raw: string) =>
		save(scale.map((step, j) => (j === i ? { ...step, [field]: field === "letter" ? raw.trim() : parseFloat(raw) || 0 } : step)));
	const preset = SCALE_PRESETS.find((p) => sameScale(p.steps, scale));
	return h(
		"details",
		{ class: "kc-term kc-scale" },
		h("summary", {}, h("span", { class: "kc-term-name" }, "Grade scale"), h("span", { class: "kc-term-stats" }, preset?.name ?? "Custom")),
		h(
			"div",
			{ class: "kc-scale-body" },
			h(
				"p",
				{ class: "kc-gpa-note" },
				"Points are your school's. Cutoffs here are a fallback: each course uses its own from Canvas or its syllabus when it has them.",
			),
			h(
				"div",
				{ class: "kc-scale-presets" },
				...SCALE_PRESETS.map((p) =>
					h("button", { type: "button", class: "kc-chip", "data-key": `preset:${p.name}`, "aria-pressed": String(p === preset), onclick: () => save(p.steps) }, p.name),
				),
			),
			h(
				"table",
				{},
				h("thead", {}, h("tr", {}, h("th", {}, "Letter"), h("th", {}, "Points"), h("th", {}, "Default cutoff"), h("th", {}, ""))),
				h(
					"tbody",
					{},
					...scale.map((step, i) =>
						h(
							"tr",
							{},
							h("td", {}, h("input", { class: "kc-gpa-input", value: step.letter, "data-key": `scale:${i}:letter`, "aria-label": "Letter", onchange: (e: Event) => edit(i, "letter", (e.target as HTMLInputElement).value) })),
							h("td", {}, h("input", { class: "kc-gpa-input", type: "number", step: 0.01, min: 0, value: String(step.points), "data-key": `scale:${i}:points`, "aria-label": `Points for ${step.letter}`, onchange: (e: Event) => edit(i, "points", (e.target as HTMLInputElement).value) })),
							h("td", {}, h("input", { class: "kc-gpa-input", type: "number", step: 0.5, min: 0, max: 100, value: String(step.min), "data-key": `scale:${i}:min`, "aria-label": `Cutoff for ${step.letter}`, onchange: (e: Event) => edit(i, "min", (e.target as HTMLInputElement).value) }), " %"),
							h("td", {}, h("button", { type: "button", class: "kc-src kc-src-you", title: `Remove ${step.letter}`, onclick: () => save(scale.filter((_, j) => j !== i)) }, "remove")),
						),
					),
				),
			),
			h("button", { type: "button", class: "kc-chip", onclick: () => save([...scale, { letter: "", min: 0, points: 0 }]) }, "+ Add letter"),
		),
	);
}

// ---------- chart ----------

/** Bars for each term's GPA, a line for the cumulative GPA after it. */
function chart(history: TermGpa[], max: number): SVGSVGElement | null {
	const points = history.filter((t) => t.gpa !== null);
	if (points.length < 1) return null;
	const ns = "http://www.w3.org/2000/svg";
	const el = <K extends keyof SVGElementTagNameMap>(tag: K, attrs: Record<string, string | number>, text?: string) => {
		const n = document.createElementNS(ns, tag);
		for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, String(v));
		if (text) n.textContent = text;
		return n;
	};

	// Zoom in on where the grades live: 3.4 vs 3.8 should look different.
	const lowest = Math.min(...points.flatMap((t) => [t.gpa!, t.cumulative ?? max]));
	const floor = Math.max(0, Math.floor((lowest - 0.25) * 2) / 2);
	const W = 640;
	const H = 200;
	const pad = { top: 22, right: 12, bottom: 28, left: 34 };
	const iw = W - pad.left - pad.right;
	const ih = H - pad.top - pad.bottom;
	const y = (v: number) => pad.top + ih * (1 - (v - floor) / (max - floor));
	const slot = iw / points.length;
	const x = (i: number) => pad.left + slot * (i + 0.5);

	const svg = el("svg", { viewBox: `0 0 ${W} ${H}`, class: "kc-gpa-chart", role: "img", "aria-label": "GPA by term" });
	for (let v = floor; v <= max + 1e-9; v += 0.5) {
		svg.append(el("line", { x1: pad.left, x2: W - pad.right, y1: y(v), y2: y(v), class: "kc-grid" }));
		svg.append(el("text", { x: pad.left - 6, y: y(v) + 4, class: "kc-axis", "text-anchor": "end" }, v.toFixed(1)));
	}
	const bw = Math.min(56, slot * 0.55);
	points.forEach((t, i) => {
		svg.append(el("rect", { x: x(i) - bw / 2, y: y(t.gpa!), width: bw, height: y(floor) - y(t.gpa!), rx: 6, class: "kc-bar" }));
		svg.append(el("text", { x: x(i), y: y(t.gpa!) - 6, class: "kc-bar-label", "text-anchor": "middle" }, t.gpa!.toFixed(2)));
		svg.append(el("text", { x: x(i), y: H - 8, class: "kc-axis", "text-anchor": "middle" }, shortTerm(t.name)));
	});
	const line = points.filter((t) => t.cumulative !== null).map((t, i) => `${x(i)},${y(t.cumulative!)}`);
	if (line.length > 1) svg.append(el("polyline", { points: line.join(" "), class: "kc-cum" }));
	points.forEach((t, i) => t.cumulative !== null && svg.append(el("circle", { cx: x(i), cy: y(t.cumulative), r: 4, class: "kc-cum-dot" })));
	return svg;
}

// ---------- page ----------

/** Adds GPA, credit hours, term history, and the grade scale to Canvas's own Grades page. */
export async function gpaPage(get: () => Settings): Promise<Feature> {
	const table = document.querySelector("table.student_grades");
	if (!table) return { stop() {} };

	// Canvas heads the table "Courses I'm Taking"; matched by text, so other
	// languages and any other headings stay as Canvas wrote them.
	const heading = [...document.querySelectorAll("#content h2")].find((el) => el.textContent?.trim() === "Courses I'm Taking");
	if (heading) heading.textContent = "Current Courses";

	const courses = await allCourses().catch(() => [] as Course[]);
	const facts: Facts = { syllabus: readSyllabusCache(), scored: new Map() };
	const open = new Set<string>();
	const panel = h("section", { class: "kc-gpa", "aria-label": "GPA" });
	table.after(panel);

	// One quiet column in Canvas's table: letter, points, credits.
	const cells: HTMLElement[] = [];
	const renderTableCells = (rows: Map<string, Row>, s: Settings) => {
		cells.forEach((c) => c.remove());
		cells.length = 0;
		for (const tr of table.querySelectorAll("tr")) {
			const row = rows.get(courseIdFrom(tr.querySelector("td.course a")?.getAttribute("href")) ?? "");
			if (!row) continue;
			const step = gradeFor(asGpa(row), s.gpaScale);
			const td = h("td", { class: "kc-gpa-cell" }, ...(step ? [h("b", {}, step.letter), ` ${step.points.toFixed(1)}`, h("small", {}, `${fmtCredits(row.credits)} cr`)] : []));
			tr.querySelector("td.percent")?.after(td);
			cells.push(td);
		}
	};

	const creditInput = (r: Row) => {
		const id = String(r.course.id);
		const input = h("input", {
			type: "number",
			min: 0,
			max: 12,
			step: 0.5,
			class: "kc-gpa-input",
			value: fmtCredits(r.credits),
			"aria-label": `Credit hours for ${r.course.name}`,
			"data-key": `credits:${id}`,
			onchange: (e: Event) => {
				const v = parseFloat((e.target as HTMLInputElement).value);
				void saveSettings({ gpaCredits: { ...get().gpaCredits, [id]: Number.isFinite(v) ? v : 0 } });
			},
		});
		const tag =
			r.source === "you"
				? h(
						"button",
						{
							type: "button",
							class: "kc-src kc-src-you",
							title: "Use the syllabus again",
							onclick: () => {
								const { [id]: _, ...rest } = get().gpaCredits;
								void saveSettings({ gpaCredits: rest });
							},
						},
						"yours ×",
					)
				: h("span", { class: `kc-src kc-src-${r.source}`, title: r.source === "syllabus" ? "Read from the course syllabus" : "The syllabus doesn't say; this is a guess" }, r.source === "syllabus" ? "syllabus" : "guess");
		return h("span", { class: "kc-credit" }, input, tag);
	};

	/** Canvas's total when it shows one; otherwise a pick of the course's scored assignments. */
	const scoreCell = (r: Row) => {
		const id = String(r.course.id);
		if (!r.candidates.length) return h("td", { class: "kc-num" }, r.grade?.score != null ? fmtPct(r.grade.score) : "--");
		const chosen = get().gpaSources[id];
		return h(
			"td",
			{ class: "kc-num" },
			h(
				"select",
				{
					class: "kc-gpa-input kc-source",
					"aria-label": `Which assignment holds the grade for ${r.course.name}`,
					"data-key": `source:${id}`,
					title: "Canvas hides this course's total. Pick the assignment your instructor posts the course grade in.",
					onchange: (e: Event) => void saveSettings({ gpaSources: { ...get().gpaSources, [id]: (e.target as HTMLSelectElement).value } }),
				},
				h("option", { value: "none", selected: !r.fromAssignment }, "--"),
				...r.candidates.map((a) => h("option", { value: String(a.id), selected: r.fromAssignment?.id === a.id }, `${fmtPct(a.pct)} · ${a.name}`)),
			),
			r.fromAssignment && !chosen ? h("small", { class: "kc-src" }, "guessed; change if wrong") : null,
		);
	};

	const letterSelect = (r: Row, s: Settings) => {
		const id = String(r.course.id);
		const own = s.gpaLetters[id] ?? "";
		const auto = gradeFor({ score: r.grade?.score ?? null, letter: r.grade?.letter ?? null, credits: 1, cutoffs: r.cutoffs }, s.gpaScale);
		const why = { canvas: "Cutoffs from the course's Canvas grading scheme", syllabus: "Cutoffs from the course syllabus", default: "Cutoffs from your default scale" }[r.cutoffSource];
		return h(
			"select",
			{
				class: "kc-gpa-input kc-letter",
				"aria-label": `Letter grade for ${r.course.name}`,
				"data-key": `letter:${id}`,
				title: `${why}. Pick a letter to match your transcript.`,
				onchange: (e: Event) => {
					const v = (e.target as HTMLSelectElement).value;
					const { [id]: _, ...rest } = get().gpaLetters;
					void saveSettings({ gpaLetters: v ? { ...rest, [id]: v } : rest });
				},
			},
			h("option", { value: "", selected: !own }, auto ? `${auto.letter} (auto)` : "--"),
			...s.gpaScale.map((step) => h("option", { value: step.letter, selected: own === step.letter }, step.letter)),
		);
	};

	const render = () => keepFocus(panel, renderNow);
	const renderNow = () => {
		const s = get();
		const groups = groupTerms(courses, s, facts);
		const terms = groups.filter((g) => g.key !== "other");
		const other = groups.filter((g) => g.key === "other");
		const history = termHistory(
			[...terms, ...other].map((g) => ({ name: g.name, courses: g.rows.map(asGpa) })),
			s.gpaScale,
			{ gpa: s.gpaPriorGpa, credits: s.gpaPriorCredits },
		);
		const byName = new Map(history.map((t) => [t.name, t]));
		const latest = history.at(-1);
		const current = [...terms].reverse().find((g) => g.rows.some((r) => !isPast(r.course)));
		const currentGpa = current ? byName.get(current.name) : undefined;
		if (current && !open.size) open.add(current.key);
		const max = Math.max(...s.gpaScale.map((x) => x.points), 4);

		renderTableCells(new Map(groups.flatMap((g) => g.rows.map((r) => [String(r.course.id), r] as const))), s);

		const termBlock = (g: TermGroup) => {
			const t = byName.get(g.name);
			const details = h(
				"details",
				{ class: "kc-term", open: open.has(g.key) },
				h(
					"summary",
					{},
					h("span", { class: "kc-term-name" }, g.name),
					g.key === "other" && !t?.credits
						? h("span", { class: "kc-term-stats" }, `${g.rows.length} courses · no credit`)
						: h("span", { class: "kc-term-stats" }, t?.gpa != null ? h("b", {}, fmt(t.gpa)) : "no GPA yet", ` · ${fmtCredits(t?.credits ?? 0)} credits`),
				),
				h(
					"table",
					{},
					h("thead", {}, h("tr", {}, h("th", {}, "Course"), h("th", {}, "Score"), h("th", {}, "Grade"), h("th", {}, "Credits"))),
					h(
						"tbody",
						{},
						...g.rows.map((r) => {
							const counted = r.credits > 0 && !!gradeFor(asGpa(r), s.gpaScale);
							return h(
								"tr",
								{ class: counted ? undefined : "kc-uncounted" },
								h(
									"td",
									{},
									h("a", { href: `/courses/${r.course.id}/grades` }, r.course.course_code),
									h("small", {}, r.course.name),
									g.key !== "other" && r.credits > 0 && !counted
										? h("small", { class: "kc-missing" }, r.candidates.length ? "Not counted: pick where the grade is posted." : "Not counted: Canvas has no grade. Pick the one on your transcript.")
										: null,
								),
								scoreCell(r),
								h("td", {}, letterSelect(r, s)),
								h("td", {}, creditInput(r)),
							);
						}),
					),
				),
			);
			details.addEventListener("toggle", () => (details.open ? open.add(g.key) : open.delete(g.key)));
			return details;
		};

		const prior = (key: "gpaPriorGpa" | "gpaPriorCredits", label: string, step: string) =>
			h(
				"label",
				{},
				label,
				h("input", {
					type: "number",
					min: 0,
					step,
					class: "kc-gpa-input",
					"data-key": key,
					value: s[key] ? String(s[key]) : "",
					placeholder: "0",
					onchange: (e: Event) => void saveSettings({ [key]: parseFloat((e.target as HTMLInputElement).value) || 0 }),
				}),
			);

		const scaleOpen = panel.querySelector<HTMLDetailsElement>(".kc-scale")?.open ?? false;
		const scale = scaleEditor(s);
		(scale as HTMLDetailsElement).open = scaleOpen;

		panel.replaceChildren(
			h(
				"div",
				{ class: "kc-gpa-stats" },
				h("div", {}, h("strong", {}, fmt(latest?.cumulative)), h("span", {}, "Cumulative GPA")),
				h("div", {}, h("strong", {}, fmt(currentGpa?.gpa)), h("span", {}, current ? `${current.name}` : "This term")),
				h("div", {}, h("strong", {}, fmtCredits(latest?.cumulativeCredits ?? 0)), h("span", {}, "Credits counted")),
			),
			chart(history, max) ?? h("p", { class: "kc-gpa-note" }, "No graded terms yet."),
			h("div", { class: "kc-terms" }, ...[...terms].reverse().map(termBlock), ...other.map(termBlock), scale),
			h(
				"div",
				{ class: "kc-gpa-prior" },
				h("span", {}, "Work outside Canvas (transfer, earlier schools)"),
				prior("gpaPriorGpa", "GPA", "0.01"),
				prior("gpaPriorCredits", "Credits", "1"),
			),
			h(
				"p",
				{ class: "kc-gpa-note" },
				"Credits and grade cutoffs come from each syllabus when it says, and are yours to correct. Finished courses use Canvas's final score; set a grade to match your transcript when they differ. Nothing leaves your browser.",
			),
		);
	};

	render();
	// Courses with no Canvas total might post the grade as an assignment.
	const hidden = courses.filter((c) => isRealTerm(c) && !gpaGrade(c));
	Promise.all([
		syllabusFacts(courses).then((f) => (facts.syllabus = f)),
		inBatches(hidden, 4, (c) =>
			scoredAssignments(c.id)
				.then((a) => void facts.scored.set(String(c.id), a))
				.catch(() => {}),
		),
	])
		.then(render)
		.catch((e) => console.warn("[kierans-canvas] gpa facts", e));

	return {
		stop() {
			panel.remove();
			cells.forEach((c) => c.remove());
			if (heading) heading.textContent = "Courses I'm Taking";
		},
		update: render,
	};
}
