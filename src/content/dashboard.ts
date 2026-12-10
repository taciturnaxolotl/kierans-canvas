import type { Settings } from "../shared/settings";
import { formatDue } from "../shared/time";
import { liftForDark, parseColor, toHex } from "../shared/color";
import { gradeFor } from "../shared/gpa";
import { allCourses, courseIdFrom, gpaGrade, isPast, type Course } from "./canvas";
import { isRealTerm, readSyllabusCache, resolveGrade, scoredAssignments, syllabusFacts, type Facts } from "./grading";
import { darkTheme, h, keepFocus, onMutate, type Feature } from "./dom";
import { checkButton } from "./planner-ui";
import { courseOf, dueOf, isDone, TASK_TYPES, type PlannerItem, withinOverdueLimit } from "./planner-item";
import { loadPlanner, planner } from "./planner";

function cardCourse(card: Element): string | null {
	return courseIdFrom(card.querySelector("a.ic-DashboardCard__link, a[href*='/courses/']")?.getAttribute("href"));
}

/** The new dashboard's course widgets: `course-<id>-image` on the hero, no stable classes. */
const WIDGET_IMAGES = '[data-testid^="course-"][data-testid$="-image"]';

/** The same letter the Grades page shows: course cutoffs, your scale, your overrides. */
function gradeBadge(course: Course, s: Settings, facts: Facts): HTMLElement | null {
	const r = resolveGrade(course, s, facts);
	if (r.grade?.score == null && !r.letter) return null;
	const step = gradeFor({ score: r.grade?.score ?? null, letter: r.letter, credits: 1, cutoffs: r.cutoffs }, s.gpaScale);
	const pct = r.grade?.score != null ? `${Math.round(r.grade.score * 100) / 100}%` : null;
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
		// A settings change must not wait on data: bump and repaint now, then
		// again (with the option of more detail) once the reads land.
		version++;
		paint();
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

	/** One paintable course surface: a classic card, or a new-dashboard widget. */
	type Surface = {
		host: HTMLElement;
		id: string;
		/** The course color from Canvas, when the surface exposes one. */
		color?: string;
		/** Where the grade badge mounts (classic cards hang it in the header). */
		badgeInto: Element | null;
		tasksOK: boolean;
	};

	/** Applies a card's course color as our tokens; returns the raw color.
	 * As-is on light pages, lifted to read on dark ones. */
	const cardColor = (card: HTMLElement): string | undefined => {
		const hero = card.querySelector<HTMLElement>(".ic-DashboardCard__header_hero")?.style.backgroundColor;
		if (!hero) return undefined;
		card.style.setProperty("--kc-card", hero);
		const rgb = parseColor(hero);
		if (rgb) card.style.setProperty("--kc-card-ink", darkTheme() ? toHex(liftForDark(rgb, 0.22)) : hero);
		return hero;
	};

	const surfaces = (): Surface[] => {
		const out: Surface[] = [];
		for (const card of document.querySelectorAll<HTMLElement>(".ic-DashboardCard")) {
			const id = cardCourse(card);
			if (!id) continue;
			out.push({ host: card, id, color: cardColor(card), badgeInto: card.querySelector(".ic-DashboardCard__header"), tasksOK: true });
		}
		// The new dashboard's Course grades widget paints its own percent on
		// the hero. Replace it with ours so both dashboards agree.
		for (const hero of document.querySelectorAll<HTMLElement>(WIDGET_IMAGES)) {
			const id = /^course-(\d+)-image$/.exec(hero.dataset.testid ?? "")?.[1];
			if (!id) continue;
			out.push({ host: hero, id, badgeInto: hero, tasksOK: false });
		}
		return out;
	};

	const paintNow = () => {
		const s = get();
		// Version alone covers settings and data; `version++` runs on every change.
		const key = String(version);
		const now = Date.now();
		// Reading surfaces applies each card's color, so it happens either way;
		// badges and task lists would grow when data lands, so they wait for it.
		const all = surfaces();
		if (!loaded) return;
		for (const { host, id, color, badgeInto, tasksOK } of all) {
			// Up to date unless the settings or data generation changed, or React
			// threw our bits away. (Not every surface gets a badge, so "has a
			// badge" alone can't be the test.)
			const intact =
				host.getAttribute("data-kc-key") === key &&
				(host.getAttribute("data-kc-badge") !== "1" || !!host.querySelector(".kc-grade")) &&
				(!s.cardTasks || !tasksOK || !!host.querySelector(".kc-tasks"));
			if (intact) continue;
			host.querySelectorAll(".kc-grade, .kc-tasks").forEach((n) => n.remove());
			host.setAttribute("data-kc-key", key);
			const course = courses.get(id);
			const badge = s.cardGrades && course ? gradeBadge(course, s, facts) : null;
			if (badge && badgeInto) badgeInto.append(badge);
			host.setAttribute("data-kc-badge", badge ? "1" : "0");
			if (s.cardTasks && tasksOK) cardTasks(host, id, s, color, now);
		}
	};

	const cardTasks = (host: HTMLElement, id: string, s: Settings, hero: string | undefined, now: number) => {
		const mine = planner.items
			.filter((i) => courseOf(i) === id && TASK_TYPES.has(i.plannable_type))
			.filter((i) => planner.wasToggled(i) || !(s.hideCompleted && isDone(i)))
			// Past items only earn a spot when they are still owed.
			.filter((i) => dueOf(i).getTime() >= now || planner.wasToggled(i) || (s.cardTasksPastDue && !isDone(i) && withinOverdueLimit(i, s.overdueDays, now)))
			.sort((a, b) => dueOf(a).getTime() - dueOf(b).getTime())
			.slice(0, s.cardTasksMax);
		host.append(taskList(mine, s, hero));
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
			document.querySelectorAll(".kc-grade, .kc-tasks").forEach((n) => n.remove());
			document.querySelectorAll("[data-kc-key]").forEach((n) => (n.removeAttribute("data-kc-key"), n.removeAttribute("data-kc-badge")));
		},
		update: () => void load().catch(() => {}),
	};
}
