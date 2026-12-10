import { startOfDay, withinOverdue } from "../shared/time";

/** Pure planner-item policy: shapes and readers, no browser, no state. */

export type PlannerItem = {
	course_id?: number;
	context_name?: string;
	plannable_type: string;
	plannable_id: number;
	plannable_date: string;
	plannable: {
		title: string;
		due_at?: string | null;
		todo_date?: string;
		read_state?: string;
		points_possible?: number | null;
		course_id?: number | null;
		/** Planner notes can point at an assignment; Canvas then links them there. */
		linked_object_html_url?: string | null;
	};
	html_url?: string;
	submissions: false | { submitted: boolean; excused: boolean; graded: boolean; missing: boolean };
	planner_override: { id: number; marked_complete: boolean } | null;
};

export const TASK_TYPES = new Set(["assignment", "quiz", "discussion_topic", "sub_assignment", "planner_note", "wiki_page", "calendar_event"]);
export const NEWS_TYPES = new Set(["announcement"]);

export type Tab = "tasks" | "news" | "done";

/** Whether overdue work is recent enough to show (0 shows everything owed). */
export function withinOverdueLimit(i: PlannerItem, days: number, now = Date.now()): boolean {
	return withinOverdue(dueOf(i), days, now);
}

/** Canvas planner semantics: an explicit check mark beats the submission state. */
export function isDone(i: PlannerItem): boolean {
	if (i.planner_override) return i.planner_override.marked_complete;
	return !!i.submissions && (i.submissions.submitted || i.submissions.excused);
}

/** An announcement has been read (read_state only exists on discussions). */
export const isRead = (i: PlannerItem): boolean => i.plannable.read_state === "read";

/** Explicitly unread only: read_state is optional, and absent means "unknown". */
export const isUnread = (i: PlannerItem): boolean => i.plannable.read_state === "unread";

/** Whether `i` belongs on `tab` by raw state, ignoring the undo window on a
 * quick toggle. Discussions settle by being read; work settles by submission. */
export function belongsOn(tab: Tab, i: PlannerItem): boolean {
	const news = NEWS_TYPES.has(i.plannable_type);
	if (tab === "tasks") return !news && !isDone(i);
	if (tab === "news") return news && isUnread(i);
	return news ? isRead(i) : isDone(i);
}

export function dueOf(i: PlannerItem): Date {
	return new Date(i.plannable.due_at ?? i.plannable.todo_date ?? i.plannable_date);
}

export function courseOf(i: PlannerItem): string | null {
	const id = i.course_id ?? i.plannable.course_id;
	return id ? String(id) : null;
}

/** Stable identity: Canvas type and id, not the object (refreshes replace items). */
export const keyOf = (i: PlannerItem): string => `${i.plannable_type}:${i.plannable_id}`;

/** What a course's progress looks like to the rings: label, color, tally. */
export type PeriodStat = { label: string; color: string; done: number; total: number };

/** What the progress rings count for one period: work due since local midnight,
 * plus overdue open work that survived the cutoff, bucketed by course. */
export function periodProgress(tasks: PlannerItem[], meta: (id: string | null, i: PlannerItem) => Pick<PeriodStat, "label" | "color">, overdueDays: number, now: Date): PeriodStat[] {
	const midnight = startOfDay(now);
	const counted = new Map<string, PeriodStat>();
	for (const i of tasks) {
		const course = courseOf(i);
		const done = isDone(i);
		if ((done && dueOf(i).getTime() < midnight) || (!done && !withinOverdueLimit(i, overdueDays, now.getTime()))) continue;
		const stat = counted.get(course ?? "other") ?? { ...meta(course, i), done: 0, total: 0 };
		stat.total++;
		if (done) stat.done++;
		counted.set(course ?? "other", stat);
	}
	return [...counted.values()];
}
