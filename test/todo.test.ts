import { describe, expect, test } from "bun:test";
import { belongsOn, type PlannerItem } from "../src/content/planner-item";

const task = (submission: boolean, type = "assignment"): PlannerItem => ({
	plannable_type: type,
	plannable_id: 1,
	plannable_date: "2026-12-10",
	plannable: { title: "t", due_at: "2026-12-10" },
	submissions: submission ? { submitted: true, excused: false, graded: false, missing: false } : false,
	planner_override: null,
});
const news = (read: boolean): PlannerItem => ({
	plannable_type: "announcement",
	plannable_id: 2,
	plannable_date: "2026-12-10",
	plannable: { title: "t", course_id: 1, read_state: read ? "read" : "unread" },
	submissions: false,
	planner_override: null,
	course_id: 1,
});

describe("tab membership", () => {
	test("tasks want open work, not done work", () => {
		expect(belongsOn("tasks", task(false))).toBe(true);
		expect(belongsOn("tasks", task(true))).toBe(false);
	});
	test("news wants unread announcements", () => {
		expect(belongsOn("news", news(false))).toBe(true);
		expect(belongsOn("news", news(true))).toBe(false);
	});
	test("an announcement with no read state is neither unread nor read", () => {
		const unknown: PlannerItem = { ...news(false), plannable: { title: "t", course_id: 1 } };
		expect(belongsOn("news", unknown)).toBe(false);
		expect(belongsOn("done", unknown)).toBe(false);
	});
	test("a read but unsubmitted discussion counts as open work", () => {
		const read = task(false, "discussion_topic");
		read.plannable.read_state = "read";
		expect(belongsOn("done", read)).toBe(false);
		expect(belongsOn("tasks", read)).toBe(true);
	});
	test("an uncheck override beats a real submission", () => {
		const submitted = { ...task(true), planner_override: { id: 1, marked_complete: false } };
		expect(belongsOn("done", submitted)).toBe(false);
		expect(belongsOn("tasks", submitted)).toBe(true);
	});
	test("an excused item counts as done", () => {
		const excused = { ...task(false), submissions: { submitted: false, excused: true, graded: false, missing: false } };
		expect(belongsOn("tasks", excused)).toBe(false);
	});
	test("a planner-completed announcement is still unread news", () => {
		const doneNews = { ...news(false), planner_override: { id: 1, marked_complete: true } };
		expect(belongsOn("done", doneNews)).toBe(false);
		expect(belongsOn("news", doneNews)).toBe(true);
	});
	test("an announcement never belongs on the tasks tab", () => {
		for (const state of [news(false), news(true), { ...news(false), planner_override: { id: 1, marked_complete: true } }])
			expect(belongsOn("tasks", state)).toBe(false);
	});

	test("done collects checked-off tasks and read announcements", () => {
		expect(belongsOn("done", task(true))).toBe(true);
		expect(belongsOn("done", task(false))).toBe(false);
		expect(belongsOn("done", news(true))).toBe(true);
		expect(belongsOn("done", news(false))).toBe(false);
	});
});
