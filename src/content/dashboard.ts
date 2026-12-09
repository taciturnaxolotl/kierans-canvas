import type { Settings } from "../shared/settings";
import { formatDue } from "../shared/time";
import { liftForDark, parseColor, toHex } from "../shared/color";
import { gradeFor } from "../shared/gpa";
import { allCourses, courseIdFrom, gpaGrade, isPast, type Course } from "./canvas";
import { isRealTerm, readSyllabusCache, resolveGrade, scoredAssignments, syllabusFacts, type Facts } from "./grading";
import { h, keepFocus, onMutate, type Feature } from "./dom";
import { checkButton } from "./planner-ui";
import { courseOf, dueOf, isDone, loadPlanner, planner, type PlannerItem, TASK_TYPES, withinOverdueLimit } from "./planner";

function cardCourse(card: Element): string | null {
	return courseIdFrom(card.querySelector("a.ic-DashboardCard__link, a[href*='/courses/']")?.getAttribute("href"));
}

/** The new dashboard's course widgets: `course-<id>-image` on the hero, no stable classes. */
const WIDGET_IMAGES = '[data-testid^="course-"][data-testid$="-image"]';
const svgNS = "http://www.w3.org/2000/svg";

function gradeRing(letter: string, score: number): HTMLElement {
	const r = 16;
	const c = 2 * Math.PI * r;
	const svg = document.createElementNS(svgNS, "svg");
	svg.setAttribute("viewBox", "0 0 40 40");
	svg.setAttribute("aria-hidden", "true");
	const track = document.createElementNS(svgNS, "circle");
	const arc = document.createElementNS(svgNS, "circle");
	for (const el of [track, arc]) {
		el.setAttribute("cx", "20");
		el.setAttribute("cy", "20");
		el.setAttribute("r", String(r));
		svg.append(el);
	}
	track.setAttribute("class", "kc-ring-track");
	arc.setAttribute("class", "kc-ring-arc");
	arc.setAttribute("stroke-dasharray", c.toFixed(3));
	arc.setAttribute("stroke-dashoffset", (c * (1 - Math.min(score, 100) / 100)).toFixed(3));
	const exact = `${Math.round(score * 100) / 100}%`;
	return h("span", { class: "kc-ring kc-keep", title: letter ? `${letter} · ${exact}` : exact }, svg, h("strong", {}, `${Math.round(score)}%`));
}

/** The same letter the Grades page shows: course cutoffs, your scale, your overrides. */
function gradeBadge(course: Course, s: Settings, facts: Facts): HTMLElement | null {
	const r = resolveGrade(course, s, facts);
	if (r.grade?.score == null && !r.letter) return null;
	const step = gradeFor({ score: r.grade?.score ?? null, letter: r.letter, credits: 1, cutoffs: r.cutoffs }, s.gpaScale);
	const pct = r.grade?.score != null ? `${Math.round(r.grade.score * 100) / 100}%` : null;
	// A letter without a score has no arc to draw; keep the pill for those.
	if (s.cardRings && r.grade?.score != null) return gradeRing(step?.letter ?? "", r.grade.score);
	return h("span", { class: "kc-grade kc-keep" }, step?.letter ?? pct ?? "", step && pct ? h("small", {}, pct) : null);
}

function taskList(items: PlannerItem[], s: Settings, color: string | undefined): HTMLElement {
	const now = new Date();
	const list = h("ul", { class: "kc-tasks-list" });
	for (const i of items) {
		const due = dueOf(i);
		const done = isDone(i);
		list.append(
			h(
				"li",
				{ class: [done ? "kc-done" : due < now ? "kc-late" : "", planner.wasToggled(i) && done ? "kc-leaving" : ""].join(" ").trim() || undefined },
				checkButton(i),
				h("a", { href: i.html_url ?? "#", title: i.plannable.title }, i.plannable.title),
				h("time", { datetime: due.toISOString(), title: due.toLocaleString() }, formatDue(due, now, { relative: s.relativeDates, use24h: s.use24h })),
			),
		);
	}
	return h(
		"div",
		{ class: "kc-tasks kc-keep", style: color ? `--kc-course:${color}` : undefined },
		h("h3", {}, "Due"),
		items.length ? list : h("p", { class: "kc-tasks-empty" }, "Nothing due"),
	);
}

/**
 * Grades and upcoming work on the classic course cards. Everything comes from
 * the same APIs Canvas's own grades page and planner use.
 */
export function dashboard(get: () => Settings): Feature {
	let courses = new Map<string, Course>();
	const facts: Facts = { syllabus: readSyllabusCache(), scored: new Map() };
	let version = 0;
	// Cards painted before the data arrives would grow when it does.
	let loaded = false;

	const load = async () => {
		const s = get();
		const [cs] = await Promise.all([s.cardGrades ? allCourses() : Promise.resolve([]), s.cardTasks ? loadPlanner() : null]);
		courses = new Map(cs.map((c) => [String(c.id), c]));
		loaded = true;
		version++;
		paint();
		if (!s.cardGrades) return;
		// Cutoffs and hidden totals need more reading; paint again once known.
		// Current courses, not the cards on screen: React may not have drawn them yet.
		const onCards = cs.filter((c) => !isPast(c) && isRealTerm(c));
		await Promise.all([
			syllabusFacts(onCards).then((f) => (facts.syllabus = f)),
			...onCards.filter((c) => !gpaGrade(c)).map((c) => scoredAssignments(c.id).then((a) => facts.scored.set(String(c.id), a))),
		]).catch(() => {});
		version++;
		paint();
	};

	const paintNow = () => {
		const s = get();
		const key = JSON.stringify([document.documentElement.getAttribute("data-kc-theme"), s.gpaScale, s.gpaLetters, s.gpaSources, s.cardGrades, s.cardRings, s.cardTasks, s.cardTasksMax, s.hideCompleted, s.relativeDates, s.use24h, s.cardTasksPastDue, version]);
		const now = Date.now();
		for (const card of document.querySelectorAll<HTMLElement>(".ic-DashboardCard")) {
			const id = cardCourse(card);
			if (!id) continue;
			const hero = (card.querySelector(".ic-DashboardCard__header_hero") as HTMLElement | null)?.style.backgroundColor;
			if (hero) {
				card.style.setProperty("--kc-card", hero);
				// The course color as text: as-is on light pages, lifted to read on dark ones.
				const rgb = parseColor(hero);
				const dark = document.documentElement.getAttribute("data-kc-theme") === "dark";
				if (rgb) card.style.setProperty("--kc-card-ink", dark ? toHex(liftForDark(rgb, 0.22)) : hero);
			}
			if (!loaded) continue;
			// Up to date unless the settings or data changed, or React threw our bits away.
			// (Not every card gets a badge, so "has a badge" can't be the test.)
			const intact = (card.getAttribute("data-kc-badge") !== "1" || card.querySelector(".kc-grade, .kc-ring")) && (!s.cardTasks || card.querySelector(".kc-tasks"));
			if (card.getAttribute("data-kc-key") === key && intact) continue;
			card.querySelectorAll(".kc-grade, .kc-ring, .kc-tasks").forEach((n) => n.remove());
			card.setAttribute("data-kc-key", key);

			const course = courses.get(id);
			const badge = s.cardGrades && course ? gradeBadge(course, s, facts) : null;
			if (badge) card.querySelector(".ic-DashboardCard__header")?.append(badge);
			card.setAttribute("data-kc-badge", badge ? "1" : "0");
			if (s.cardTasks) {
				const mine = planner.items
					.filter((i) => courseOf(i) === id && TASK_TYPES.has(i.plannable_type))
					.filter((i) => planner.wasToggled(i) || !(s.hideCompleted && isDone(i)))
					// Past items only earn a spot when they are still owed.
					.filter((i) => dueOf(i).getTime() >= now || planner.wasToggled(i) || (s.cardTasksPastDue && !isDone(i) && withinOverdueLimit(i, s.overdueDays, now)))
					.sort((a, b) => dueOf(a).getTime() - dueOf(b).getTime())
					.slice(0, s.cardTasksMax);
				card.append(taskList(mine, s, hero));
			}
		}
		// The new dashboard's Course grades widget paints its own percent on
		// the hero. Replace it with ours so both dashboards agree.
		for (const hero of document.querySelectorAll<HTMLElement>(WIDGET_IMAGES)) {
			const id = /^course-(\d+)-image$/.exec(hero.dataset.testid ?? "")?.[1];
			if (!id) continue;
			const color = (hero.querySelector(":scope > div[style*='background-color']") as HTMLElement | null)?.style.backgroundColor;
			if (color) hero.style.setProperty("--kc-card", color);
			if (!loaded) continue;
			const intact = hero.getAttribute("data-kc-badge") !== "1" || !!hero.querySelector(".kc-grade, .kc-ring");
			if (hero.getAttribute("data-kc-key") === key && intact) continue;
			hero.querySelectorAll(".kc-grade, .kc-ring").forEach((n) => n.remove());
			hero.setAttribute("data-kc-key", key);
			const course = courses.get(id);
			const badge = s.cardGrades && course ? gradeBadge(course, s, facts) : null;
			if (badge) hero.append(badge);
			hero.setAttribute("data-kc-badge", badge ? "1" : "0");
		}
	};

	const paint = () => {
		const box = document.querySelector(".ic-DashboardCard__box") ?? document.body;
		keepFocus(box, paintNow);
	};

	const unsubscribe = planner.subscribe(() => {
		version++;
		paint();
	});
	const stop = onMutate(() => {
		if (document.querySelector(`.ic-DashboardCard, ${WIDGET_IMAGES}`)) paint();
	}, "dashboard");
	load().catch((e) => console.warn("[kierans-canvas] dashboard", e));
	return {
		stop() {
			stop();
			unsubscribe();
			document.querySelectorAll(".kc-grade, .kc-ring, .kc-tasks").forEach((n) => n.remove());
			document.querySelectorAll("[data-kc-key]").forEach((n) => (n.removeAttribute("data-kc-key"), n.removeAttribute("data-kc-badge")));
		},
		update: () => void load().catch(() => {}),
	};
}
