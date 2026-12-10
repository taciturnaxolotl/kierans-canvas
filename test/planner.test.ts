import { describe, expect, test } from "bun:test";
import { periodProgress, type PeriodStat, type PlannerItem } from "../src/content/planner-item";

const local = (d: number, h = 12) => new Date(2026, 11, d, h).toISOString();
const item = (o: { due: string; course?: number; done?: boolean; id?: number }): PlannerItem => ({
	plannable_type: "assignment",
	plannable_id: o.id ?? 1,
	plannable_date: o.due,
	plannable: { title: "t", due_at: o.due, course_id: o.course ?? null },
	submissions: o.done ? { submitted: true, excused: false, graded: false, missing: false } : false,
	planner_override: null,
	...(o.course ? { course_id: o.course } : {}),
});
const meta = (id: string | null): Pick<PeriodStat, "label" | "color"> => ({ label: id ?? "Other", color: id ? "#123456" : "var(--kc-t-accent)" });

describe("progress period policy", () => {
	const now = new Date(2026, 11, 9, 12);

	test("counts work due since midnight, and finished work only from today", () => {
		const tasks = [
			item({ due: local(9, 23), course: 1, done: true, id: 1 }),
			item({ due: local(8, 23), course: 1, done: true, id: 2 }),
		];
		expect(periodProgress(tasks, meta, 14, now)).toEqual([{ label: "1", color: "#123456", done: 1, total: 1 }]);
	});

	test("keeps still-owed overdue work inside the window, drops the rest", () => {
		const tasks = [
			item({ due: local(7, 23), course: 2, id: 3 }),
			item({ due: local(1, 23), course: 2, id: 4 }),
			item({ due: local(15, 23), course: 2, id: 5 }),
		];
		expect(periodProgress(tasks, meta, 7, now)).toEqual([{ label: "2", color: "#123456", done: 0, total: 2 }]);
	});

	test("buckets by course and gives course-less work its own slice", () => {
		const tasks = [
			item({ due: local(10, 23), course: 1, done: true, id: 6 }),
			item({ due: local(10, 23), course: 1, id: 7 }),
			item({ due: local(10, 23), id: 8 }),
		];
		expect(periodProgress(tasks, meta, 14, now).sort((a, b) => a.label.localeCompare(b.label))).toEqual([
			{ label: "1", color: "#123456", done: 1, total: 2 },
			{ label: "Other", color: "var(--kc-t-accent)", done: 0, total: 1 },
		]);
	});

	test("finished work counts by due-day midnight, not by 'now'", () => {
		const tasks = [
			item({ due: local(9, 9), course: 1, done: true, id: 10 }), // due 09:00 today
			item({ due: local(9, 23), course: 1, done: true, id: 11 }),
		];
		expect(periodProgress(tasks, meta, 14, now)).toEqual([{ label: "1", color: "#123456", done: 2, total: 2 }]);
	});

	test("a toggle's optimistic check mark counts as done", () => {
		const i = item({ due: local(10, 23), course: 1, id: 9 });
		i.planner_override = { id: 0, marked_complete: true };
		expect(periodProgress([i], meta, 14, now)).toEqual([{ label: "1", color: "#123456", done: 1, total: 1 }]);
	});
});
