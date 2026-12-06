import type { Settings } from "../shared/settings";
import { formatDue } from "../shared/time";
import { gradeFor } from "../shared/gpa";
import { allCourses, courseIdFrom, gpaGrade, type Course } from "./canvas";
import { readSyllabusCache, resolveGrade, scoredAssignments, syllabusFacts, type Facts } from "./grading";
import { h, onMutate, type Feature } from "./dom";
import { courseOf, dueOf, isDone, loadPlanner, planner, TASK_TYPES, type PlannerItem } from "./planner";

function cardCourse(card: Element): string | null {
	return courseIdFrom(card.querySelector("a.ic-DashboardCard__link, a[href*='/courses/']")?.getAttribute("href"));
}

/** The same letter the Grades page shows: course cutoffs, your scale, your overrides. */
function gradeBadge(course: Course, s: Settings, facts: Facts): HTMLElement | null {
	const r = resolveGrade(course, s, facts);
	if (r.grade?.score == null && !r.letter) return null;
	const step = gradeFor({ score: r.grade?.score ?? null, letter: r.letter, credits: 1, cutoffs: r.cutoffs }, s.gpaScale);
	const pct = r.grade?.score != null ? `${Math.round(r.grade.score * 100) / 100}%` : null;
	return h("span", { class: "kc-grade" }, step?.letter ?? pct ?? "", step && pct ? h("small", {}, pct) : null);
}

function checkIcon(): SVGSVGElement {
	const ns = "http://www.w3.org/2000/svg";
	const svg = document.createElementNS(ns, "svg");
	svg.setAttribute("viewBox", "0 0 16 16");
	svg.setAttribute("aria-hidden", "true");
	const path = document.createElementNS(ns, "path");
	for (const [k, v] of Object.entries({ d: "M4 8.5l2.5 2.5L12 5.5", fill: "none", stroke: "currentColor", "stroke-width": "2", "stroke-linecap": "round", "stroke-linejoin": "round" })) path.setAttribute(k, v);
	svg.append(path);
	return svg;
}

export function checkButton(i: PlannerItem): HTMLButtonElement {
	const news = i.plannable_type === "announcement";
	const done = news ? i.plannable.read_state === "read" : isDone(i);
	const btn = h("button", {
		type: "button",
		class: "kc-check",
		role: "checkbox",
		"aria-checked": String(done),
		"aria-label": `Mark ${i.plannable.title} ${news ? (done ? "unread" : "read") : done ? "not done" : "done"}`,
		title: news ? (done ? "Mark unread" : "Mark read") : undefined,
		onclick: (e: Event) => {
			e.preventDefault();
			e.stopPropagation();
			void (news ? planner.toggleRead(i) : planner.toggle(i));
		},
	});
	btn.append(checkIcon());
	return btn;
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
		{ class: "kc-tasks", style: color ? `--kc-course:${color}` : undefined },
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

	const load = async () => {
		const s = get();
		const [cs] = await Promise.all([s.cardGrades ? allCourses() : Promise.resolve([]), s.cardTasks ? loadPlanner() : null]);
		courses = new Map(cs.map((c) => [String(c.id), c]));
		version++;
		paint();
		if (!s.cardGrades) return;
		// Cutoffs and hidden totals need more reading; paint again once known.
		const onCards = [...document.querySelectorAll(".ic-DashboardCard")].map(cardCourse).flatMap((id) => (id && courses.get(id) ? [courses.get(id)!] : []));
		await Promise.all([
			syllabusFacts(onCards).then((f) => (facts.syllabus = f)),
			...onCards.filter((c) => !gpaGrade(c)).map((c) => scoredAssignments(c.id).then((a) => facts.scored.set(String(c.id), a))),
		]).catch(() => {});
		version++;
		paint();
	};

	const paint = () => {
		const s = get();
		const key = JSON.stringify([s.gpaScale, s.gpaLetters, s.gpaSources, s.cardGrades, s.cardTasks, s.cardTasksMax, s.hideCompleted, s.relativeDates, s.use24h, s.cardTasksPastDue, version]);
		const now = Date.now();
		for (const card of document.querySelectorAll<HTMLElement>(".ic-DashboardCard")) {
			const id = cardCourse(card);
			if (!id) continue;
			const hero = (card.querySelector(".ic-DashboardCard__header_hero") as HTMLElement | null)?.style.backgroundColor;
			if (hero) card.style.setProperty("--kc-card", hero);
			const fresh = card.getAttribute("data-kc-key") === key;
			if (fresh && (!s.cardGrades || card.querySelector(".kc-grade")) && (!s.cardTasks || card.querySelector(".kc-tasks"))) continue;
			card.querySelectorAll(".kc-grade, .kc-tasks").forEach((n) => n.remove());
			card.setAttribute("data-kc-key", key);

			const course = courses.get(id);
			if (s.cardGrades && course) {
				const badge = gradeBadge(course, s, facts);
				if (badge) card.querySelector(".ic-DashboardCard__header")?.append(badge);
			}
			if (s.cardTasks) {
				const mine = planner.items
					.filter((i) => courseOf(i) === id && TASK_TYPES.has(i.plannable_type))
					.filter((i) => planner.wasToggled(i) || !(s.hideCompleted && isDone(i)))
					// Past items only earn a spot when they are still owed.
					.filter((i) => dueOf(i).getTime() >= now || planner.wasToggled(i) || (s.cardTasksPastDue && !isDone(i)))
					.sort((a, b) => dueOf(a).getTime() - dueOf(b).getTime())
					.slice(0, s.cardTasksMax);
				card.append(taskList(mine, s, hero));
			}
		}
	};

	const unsubscribe = planner.subscribe(() => {
		version++;
		paint();
	});
	const stop = onMutate(() => {
		if (document.querySelector(".ic-DashboardCard")) paint();
	});
	load().catch((e) => console.warn("[kierans-canvas] dashboard", e));
	return {
		stop() {
			stop();
			unsubscribe();
			document.querySelectorAll(".kc-grade, .kc-tasks").forEach((n) => n.remove());
			document.querySelectorAll("[data-kc-key]").forEach((n) => n.removeAttribute("data-kc-key"));
		},
		update: () => void load().catch(() => {}),
	};
}
