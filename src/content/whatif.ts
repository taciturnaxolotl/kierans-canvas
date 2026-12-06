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

/**
 * What-if scores typed into Canvas's own grade list, by assignment id.
 * Canvas keeps each row's real score in `.original_score` and the tried one
 * in `.what_if_score`; they differ only while a what-if is in play.
 */
function canvasWhatIfs(): Record<number, number> {
	const out: Record<number, number> = {};
	for (const row of document.querySelectorAll<HTMLElement>("#grades_summary tr.student_assignment[id^='submission_']")) {
		const id = Number(row.id.slice("submission_".length));
		// Canvas writes "-" (not empty) back on revert; only numbers are scores.
		const tried = parseFloat(row.querySelector(".what_if_score")?.textContent ?? "");
		const real = parseFloat(row.querySelector(".original_score")?.textContent ?? "");
		if (Number.isFinite(tried) && tried !== real && Number.isFinite(id)) out[id] = tried;
	}
	return out;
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

	const panel = h("section", { class: "kc-whatif kc-keep", "aria-label": "Grade goals" });
	host.prepend(panel);


	const cutoffsFor = (s: Settings): Cutoff[] => {
		const own = course ? resolveGrade(course, s, facts).cutoffs : null;
		return (own ?? s.gpaScale.map((x) => ({ letter: x.letter, min: x.min }))).slice().sort((a, b) => b.min - a.min);
	};

	const render = () => keepFocus(panel, renderNow);
	const renderNow = () => {
		const s = settings();
		const cutoffs = cutoffsFor(s);
		const letterOf = (p: number | null) => (p === null ? "" : (stepFor(p, s.gpaScale, cutoffs)?.letter ?? ""));
		// Scores typed into Canvas's own what-if boxes count, here as in its total.
		const overrides = canvasWhatIfs();
		const tried = Object.keys(overrides).length;
		const current = courseGrade(groups, weighted, { overrides });
		const left = remaining(groups, overrides);
		const leftPoints = left.reduce((n, a) => n + a.pointsPossible, 0);

		// Goal letters: a couple below where you are, up to the top.
		const passing = cutoffs.filter((c) => c.min > 0);
		const here = passing.findIndex((c) => current !== null && current >= c.min);
		// Low to high, like the bar: up to two letters below where you are, and everything above.
		const chips = passing.slice(0, Math.min(passing.length, (here < 0 ? passing.length : here) + 3)).slice(0, 5).reverse();
		const goal = s.gradeGoals[courseId] ?? passing[Math.max(0, here - 1)]?.letter ?? passing[0]?.letter ?? "A";
		const target = passing.find((c) => c.letter === goal)?.min ?? 90;
		const need = neededAverage(groups, weighted, target, overrides);

		// The bar spans from a little under the lowest letter on offer, to 100.
		const lows = [current ?? 100, ...chips.map((c) => c.min)];
		const floor = Math.max(0, Math.floor(Math.min(...lows) - 3));
		const at = (p: number) => `${Math.max(0, Math.min(100, ((p - floor) / (100 - floor)) * 100))}%`;

		const projectedMark = h("span", { class: "kc-bar-mark kc-bar-proj", title: "Where you'd finish" });
		const projectedText = h("b", {});
		const projectedLetter = h("span", { class: "kc-wi-chip-letter" });
		const sliderValue = h("output", {});
		const showProjection = (avg: number) => {
			const p = courseGrade(groups, weighted, { overrides, fill: avg / 100 });
			sliderValue.textContent = `${avg}%`;
			projectedText.textContent = pct(p);
			projectedLetter.textContent = letterOf(p);
			projectedMark.style.left = at(p ?? 0);
		};

		const bar = h(
			"div",
			{ class: "kc-bar", role: "img", "aria-label": `Now ${pct(current)}; ${goal} starts at ${target}%` },
			h("span", { class: "kc-bar-goal", style: `left:${at(target)};right:${100 - parseFloat(at(passing.find((c) => c.min > target)?.min ?? 100))}%` }),
			// Every cutoff gets a tick; only the letters you can aim for get a label.
			...passing
				.filter((c) => c.min >= floor && c.min <= 100)
				.map((c) =>
					h("span", { class: `kc-bar-tick${c.letter === goal ? " kc-on" : ""}`, style: `left:${at(c.min)}` }, chips.some((x) => x.letter === c.letter) ? h("i", {}, c.letter) : ""),
				),
			current !== null ? h("span", { class: "kc-bar-mark kc-bar-now", style: `left:${at(current)}`, title: "Now" }) : null,
			left.length ? projectedMark : null,
		);

		const verdict =
			need === null
				? h("p", { class: "kc-wi-answer" }, "Everything is graded.")
				: need === 0
					? h("p", { class: "kc-wi-answer kc-good" }, h("strong", {}, "Locked in"), " even with zeros on the rest")
					: need === Infinity
						? h("p", { class: "kc-wi-answer kc-bad" }, h("strong", {}, "Out of reach"), " even with full marks")
						: h(
								"p",
								{ class: `kc-wi-answer${need > 100 ? " kc-bad" : ""}` },
								"Average ",
								h("strong", {}, pct(Math.ceil(need * 10) / 10)),
								need > 100 ? " on the rest, with extra credit" : " on the rest",
							);

		const avg0 = Math.max(0, Math.min(100, Math.round(current ?? 90)));
		const slider = h("input", {
			type: "range",
			min: 0,
			max: 100,
			step: 1,
			value: String(avg0),
			"data-key": "assume",
			"aria-label": "Average on remaining work",
			oninput: (e: Event) => showProjection(Number((e.target as HTMLInputElement).value)),
		});

		panel.replaceChildren(
			h(
				"header",
				{ class: "kc-wi-head" },
				h("h2", {}, "What if", tried ? h("span", { class: "kc-wi-tried", title: "Includes the scores you're trying in the list" }, ` · ${tried} tried`) : ""),
				h("span", { class: "kc-wi-now" }, h("strong", {}, pct(current)), h("span", { class: "kc-wi-chip-letter" }, letterOf(current))),
			),
			bar,
			h(
				"div",
				{ class: "kc-wi-section" },
				h("span", { class: "kc-wi-label" }, "Aim for"),
				h(
					"div",
					{ class: "kc-wi-chips", role: "group", "aria-label": "Target letter" },
					...chips.map((c) =>
						h(
							"button",
							{
								type: "button",
								class: "kc-wi-chip",
								"data-key": `goal:${c.letter}`,
								"aria-pressed": String(c.letter === goal),
								title: `${c.min}% and up`,
								onclick: () => void saveSettings({ gradeGoals: { ...settings().gradeGoals, [courseId]: c.letter } }),
							},
							c.letter,
						),
					),
				),
				verdict,
			),
			left.length
				? h(
						"div",
						{ class: "kc-wi-section" },
						h("label", { class: "kc-wi-label kc-wi-slider-label" }, "If I average", sliderValue),
						slider,
						h("p", { class: "kc-wi-answer" }, "Finish at ", projectedText, " ", projectedLetter),
					)
				: "",
			left.length
				? h(
						"details",
						{ class: "kc-wi-left" },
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
				: "",
		);
		showProjection(avg0);
	};

	render();
	// Canvas rewrites a row when a what-if score is entered or reverted.
	let pending = false;
	const watch = new MutationObserver(() => {
		if (pending) return;
		pending = true;
		// A timer, not an animation frame: frames pause while the tab is hidden,
		// and a stuck "pending" would swallow every later change.
		setTimeout(() => {
			pending = false;
			render();
		}, 0);
	});
	const summary = document.querySelector("#grades_summary");
	if (summary) watch.observe(summary, { subtree: true, childList: true, characterData: true });
	// The course's own cutoffs may live in its syllabus; refine once read.
	if (course) syllabusFacts([course]).then((f) => ((facts.syllabus = f), render())).catch(() => {});

	return {
		stop: () => {
			panel.remove();
			watch.disconnect();
		},
		update: render,
	};
}
