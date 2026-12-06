import { stepFor, type Cutoff } from "../shared/gpa";
import { saveSettings, type Settings } from "../shared/settings";
import { courseGrade, neededAverage, remaining, type WhatIfGroup } from "../shared/whatif";
import { allCourses, courseIdFrom, get, getAll, type Course } from "./canvas";
import { h, keepFocus, type Feature } from "./dom";
import { readSyllabusCache, resolveGrade, syllabusFacts, type Facts } from "./grading";

type ApiAssignment = {
	id: number;
	name: string;
	points_possible: number | null;
	omit_from_final_grade?: boolean;
	due_at: string | null;
	html_url: string;
	submission?: { score: number | null; excused?: boolean | null; posted_at?: string | null; workflow_state?: string };
};
type ApiGroup = { id: number; name: string; group_weight: number; rules?: WhatIfGroup["rules"]; assignments: ApiAssignment[] };

/** Canvas's groups, shaped for the grade math. Unposted grades count as ungraded, as Canvas shows them. */
function toGroups(api: ApiGroup[]): { groups: WhatIfGroup[]; byId: Map<number, ApiAssignment> } {
	const byId = new Map<number, ApiAssignment>();
	const groups = api.map((g) => ({
		id: g.id,
		name: g.name,
		weight: g.group_weight ?? 0,
		rules: g.rules,
		assignments: g.assignments.map((a) => {
			byId.set(a.id, a);
			const s = a.submission;
			// Canvas withholds unposted scores from students, so null covers both.
			return { id: a.id, pointsPossible: a.points_possible ?? 0, score: s?.score ?? null, excused: !!s?.excused, omit: !!a.omit_from_final_grade };
		}),
	}));
	return { groups, byId };
}

const pct = (n: number | null) => (n === null ? "--" : `${Math.round(n * 100) / 100}%`);

/**
 * Goals and what-ifs on a course's Grades page, beside Canvas's own total:
 * the average still needed for a target letter, and where the course lands
 * if the rest goes a given way. Uses the same cutoffs as the GPA page.
 * Canvas's own per-assignment what-if (click a score) keeps working as is.
 */
export async function gradeGoals(settings: () => Settings): Promise<Feature> {
	const courseId = courseIdFrom(location.pathname);
	const host = document.querySelector("#student-grades-right-content");
	if (!courseId || !host) return { stop() {} };

	const [api, courses] = await Promise.all([
		getAll<ApiGroup>(`/api/v1/courses/${courseId}/assignment_groups?include[]=assignments&include[]=submission&per_page=100`),
		allCourses().catch(() => [] as Course[]),
	]);
	const course = courses.find((c) => String(c.id) === courseId) ?? (await get<Course>(`/api/v1/courses/${courseId}`).catch(() => undefined));
	const weighted = !!course?.apply_assignment_group_weights;
	const { groups, byId } = toGroups(api);
	const facts: Facts = { syllabus: readSyllabusCache(), scored: new Map() };

	const panel = h("section", { class: "kc-whatif", "aria-label": "Grade goals" });
	host.prepend(panel);

	// Expected average on what's left; starts at the current grade.
	let assume: number | null = null;

	const cutoffsFor = (s: Settings): Cutoff[] => {
		const own = course ? resolveGrade(course, s, facts).cutoffs : null;
		return (own ?? s.gpaScale.map((x) => ({ letter: x.letter, min: x.min }))).slice().sort((a, b) => b.min - a.min);
	};

	const render = () => keepFocus(panel, renderNow);
	const renderNow = () => {
		const s = settings();
		const cutoffs = cutoffsFor(s);
		const letterOf = (p: number | null) => (p === null ? "" : (stepFor(p, s.gpaScale, cutoffs)?.letter ?? ""));
		const current = courseGrade(groups, weighted);
		const left = remaining(groups);
		const leftPoints = left.reduce((n, a) => n + a.pointsPossible, 0);
		const avg = assume ?? Math.round(current ?? 90);
		const projected = courseGrade(groups, weighted, { fill: avg / 100 });

		const goal = s.gradeGoals[courseId] ?? cutoffs.find((c) => current !== null && c.min > current)?.letter ?? cutoffs[0]?.letter ?? "A";
		const target = cutoffs.find((c) => c.letter === goal)?.min ?? 90;
		const need = neededAverage(groups, weighted, target);
		const verdict =
			need === null
				? h("p", { class: "kc-whatif-verdict" }, "Everything is graded.")
				: need === 0
					? h("p", { class: "kc-whatif-verdict kc-good" }, h("b", {}, "Locked in."), ` Even zeros on the rest keep a ${goal}.`)
					: need === Infinity
						? h("p", { class: "kc-whatif-verdict kc-bad" }, h("b", {}, "Out of reach."), ` A ${goal} isn't possible on what's left.`)
						: h(
								"p",
								{ class: `kc-whatif-verdict${need > 100 ? " kc-bad" : ""}` },
								"Average ",
								h("b", {}, pct(Math.ceil(need * 10) / 10)),
								` on the rest`,
								need > 100 ? " (needs extra credit)." : ".",
							);

		const leftList = left.length
			? h(
					"details",
					{ class: "kc-whatif-left" },
					h("summary", {}, `${left.length} still to be graded · ${leftPoints} pts`),
					h(
						"ul",
						{},
						...left.map((a) => {
							const info = byId.get(a.id)!;
							return h("li", {}, h("a", { href: info.html_url }, info.name), h("span", {}, `${a.pointsPossible} pts`));
						}),
					),
				)
			: "";
		panel.replaceChildren(
			h("h2", {}, "What if"),
			h(
				"div",
				{ class: "kc-whatif-now" },
				h("span", {}, "Now"),
				h("strong", {}, pct(current)),
				h("span", { class: "kc-whatif-letter" }, letterOf(current)),
			),
			h(
				"label",
				{ class: "kc-whatif-row" },
				h("span", {}, "To finish with"),
				h(
					"select",
					{
						"data-key": "goal",
						onchange: (e: Event) => void saveSettings({ gradeGoals: { ...settings().gradeGoals, [courseId]: (e.target as HTMLSelectElement).value } }),
					},
					...cutoffs.filter((c) => c.min > 0).map((c) => h("option", { value: c.letter, selected: c.letter === goal }, `${c.letter} (${c.min}%)`)),
				),
			),
			verdict,
			h(
				"label",
				{ class: "kc-whatif-row" },
				h("span", {}, "If I average"),
				h("input", {
					type: "number",
					min: 0,
					max: 150,
					step: 1,
					value: String(avg),
					"data-key": "assume",
					"aria-label": "Average on remaining work, in percent",
					oninput: (e: Event) => {
						const v = parseFloat((e.target as HTMLInputElement).value);
						assume = Number.isFinite(v) ? v : null;
						render();
					},
				}),
				h("span", {}, "%"),
			),
			left.length
				? h("p", { class: "kc-whatif-verdict" }, "I finish at ", h("b", {}, pct(projected)), `${letterOf(projected) ? ` ${letterOf(projected)}` : ""}.`)
				: h("p", { class: "kc-whatif-verdict" }, "Nothing left to grade."),
			leftList,
			h("p", { class: "kc-whatif-note" }, "Click any score on the left to try Canvas's own what-if for one assignment."),
		);
	};

	render();
	// The course's own cutoffs may live in its syllabus; refine once read.
	if (course) syllabusFacts([course]).then((f) => ((facts.syllabus = f), render())).catch(() => {});

	return {
		stop: () => panel.remove(),
		update: render,
	};
}
