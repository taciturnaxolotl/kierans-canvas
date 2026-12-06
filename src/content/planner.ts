import { cached, getAll, send } from "./canvas";

/**
 * One copy of the user's Canvas planner, shared by the card task lists and
 * the To Do sidebar, so checking something off in one updates the other.
 * Every write goes through Canvas's planner API: check marks and custom
 * to-dos (planner notes) show up in Canvas's own planner and mobile app too.
 */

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
	new_activity?: boolean;
	submissions: false | { submitted: boolean; excused: boolean; graded: boolean; missing: boolean };
	planner_override: { id: number; marked_complete: boolean } | null;
};

export const TASK_TYPES = new Set(["assignment", "quiz", "discussion_topic", "sub_assignment", "planner_note", "wiki_page", "calendar_event"]);
export const NEWS_TYPES = new Set(["announcement"]);

const PAST_DAYS = 21;
const FUTURE_DAYS = 60;

/** Canvas planner semantics: an explicit check mark beats the submission state. */
export function isDone(i: PlannerItem): boolean {
	if (i.planner_override) return i.planner_override.marked_complete;
	return !!i.submissions && (i.submissions.submitted || i.submissions.excused);
}

export function dueOf(i: PlannerItem): Date {
	return new Date(i.plannable.due_at ?? i.plannable.todo_date ?? i.plannable_date);
}

export function courseOf(i: PlannerItem): string | null {
	const id = i.course_id ?? i.plannable.course_id;
	return id ? String(id) : null;
}

let items: PlannerItem[] = [];
let loading: Promise<PlannerItem[]> | null = null;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((fn) => fn());

function day(offset: number): string {
	return new Date(Date.now() + offset * 864e5).toISOString().slice(0, 10);
}

function invalidate() {
	for (const k of Object.keys(sessionStorage)) if (k.startsWith("kc:cache:planner")) sessionStorage.removeItem(k);
}

/** Keeps Canvas's own unread badge on the course card in step with what we marked. */
function adjustUnreadBadge(courseId: string, delta: number) {
	for (const card of document.querySelectorAll(".ic-DashboardCard")) {
		const link = card.querySelector(`a.ic-DashboardCard__action.announcements[href*="/courses/${courseId}/"]`);
		if (!link) continue;
		const badge = link.querySelector(".ic-DashboardCard__action-badge");
		const count = Math.max(0, Number(badge?.querySelector(".unread_count")?.textContent ?? 0) + delta);
		if (!count) badge?.remove();
		else if (badge) badge.querySelector(".unread_count")!.textContent = String(count);
		else
			link.querySelector(".ic-DashboardCard__action-layout")?.append(
				Object.assign(document.createElement("span"), {
					className: "ic-DashboardCard__action-badge",
					innerHTML: '<span class="unread_count">1</span><span class="screenreader-only">Unread</span>',
				}),
			);
	}
}

export function loadPlanner(): Promise<PlannerItem[]> {
	loading ??= cached(
		`planner:${day(0)}`,
		60_000,
		() => getAll<PlannerItem>(`/api/v1/planner/items?start_date=${day(-PAST_DAYS)}&end_date=${day(FUTURE_DAYS)}&per_page=100`),
		(fresh) => {
			items = fresh;
			emit();
		},
	).then((v) => {
		items = v;
		emit();
		return v;
	});
	return loading;
}

/**
 * Just toggled: lists keep these on screen for a beat so the check mark
 * visibly lands, then let them go (they live on in Done, to undo).
 */
const toggled = new WeakSet<PlannerItem>();
// Matches styles.css: a beat to show the check, then the collapse.
const LINGER_MS = 1300;
function linger(i: PlannerItem) {
	toggled.add(i);
	setTimeout(() => {
		toggled.delete(i);
		emit();
	}, LINGER_MS);
}

export const planner = {
	get items() {
		return items;
	},
	wasToggled: (i: PlannerItem) => toggled.has(i),
	subscribe(fn: () => void): () => void {
		listeners.add(fn);
		return () => listeners.delete(fn);
	},

	/** Optimistic: the circle fills now, and rolls back if Canvas says no. */
	async toggle(i: PlannerItem) {
		const done = !isDone(i);
		const before = i.planner_override;
		i.planner_override = { id: before?.id ?? 0, marked_complete: done };
		linger(i);
		emit();
		try {
			const body = { plannable_type: i.plannable_type, plannable_id: i.plannable_id, marked_complete: done };
			i.planner_override = (await (before?.id ? send("PUT", `/api/v1/planner/overrides/${before.id}`, body) : send("POST", "/api/v1/planner/overrides", body))) as PlannerItem["planner_override"];
			invalidate();
		} catch (e) {
			console.warn("[kierans-canvas] mark complete", e);
			i.planner_override = before;
			emit();
		}
	},

	/**
	 * A planner note, optionally linked to an assignment in its course. Canvas
	 * fills in the assignment's title when ours is blank, and allows only one
	 * note per assignment.
	 */
	/**
	 * Announcements are "done" once read, the same flag behind Canvas's unread
	 * badges, so toggling one marks it read (or unread again) in Canvas.
	 */
	async toggleRead(i: PlannerItem) {
		const course = courseOf(i);
		if (!course) return;
		const read = i.plannable.read_state !== "read";
		i.plannable.read_state = read ? "read" : "unread";
		linger(i);
		emit();
		try {
			await send(read ? "PUT" : "DELETE", `/api/v1/courses/${course}/discussion_topics/${i.plannable_id}/read`);
			adjustUnreadBadge(course, read ? -1 : 1);
			invalidate();
		} catch (e) {
			console.warn("[kierans-canvas] mark read", e);
			i.plannable.read_state = read ? "unread" : "read";
			emit();
		}
	},

	/** Renames or reschedules one of the user's own planner notes. */
	async updateNote(i: PlannerItem, patch: { title: string; date: Date }) {
		const before = { ...i.plannable, date: i.plannable_date };
		i.plannable.title = patch.title;
		i.plannable.todo_date = i.plannable_date = patch.date.toISOString();
		emit();
		try {
			await send("PUT", `/api/v1/planner_notes/${i.plannable_id}`, { title: patch.title, todo_date: patch.date.toISOString() });
			invalidate();
		} catch (e) {
			Object.assign(i.plannable, before);
			i.plannable_date = before.date;
			emit();
			throw e;
		}
	},

	async addNote(note: { title: string; date: Date; courseId?: string; assignmentId?: string }) {
		const saved = (await send("POST", "/api/v1/planner_notes", {
			...(note.title && { title: note.title }),
			todo_date: note.date.toISOString(),
			...(note.courseId && { course_id: Number(note.courseId) }),
			...(note.courseId && note.assignmentId && { linked_object_type: "assignment", linked_object_id: Number(note.assignmentId) }),
		})) as { id: number; title: string; todo_date: string; course_id?: number; linked_object_html_url?: string | null };
		items = [
			...items,
			{
				course_id: saved.course_id,
				plannable_type: "planner_note",
				plannable_id: saved.id,
				plannable_date: saved.todo_date,
				plannable: { title: saved.title, todo_date: saved.todo_date, course_id: saved.course_id, linked_object_html_url: saved.linked_object_html_url },
				submissions: false,
				planner_override: null,
			},
		];
		invalidate();
		emit();
	},
};
