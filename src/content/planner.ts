import { withinOverdue } from "../shared/time";
import { cached, dropCached, getAll, send } from "./canvas";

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
	submissions: false | { submitted: boolean; excused: boolean; graded: boolean; missing: boolean };
	planner_override: { id: number; marked_complete: boolean } | null;
};

export const TASK_TYPES = new Set(["assignment", "quiz", "discussion_topic", "sub_assignment", "planner_note", "wiki_page", "calendar_event"]);
export const NEWS_TYPES = new Set(["announcement"]);

const FUTURE_DAYS = 60;
/** The planner window reaches this far back; older still-owed work comes from Canvas's missing list. */
const PLANNER_PAST_DAYS = 30;

/**
 * Whether overdue work is recent enough to show, per the user's limit in
 * days (0 shows everything still owed). Upcoming work always shows.
 */
export function withinOverdueLimit(i: PlannerItem, days: number, now = Date.now()): boolean {
	return withinOverdue(dueOf(i), days, now);
}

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

/**
 * One write at a time per item, in click order: a quick double click must
 * not create two overrides, and each write must see the last one's result.
 */
const inFlight = new WeakMap<PlannerItem, Promise<unknown>>();
const overrideIds = new WeakMap<PlannerItem, number>();
function serially(i: PlannerItem, write: () => Promise<unknown>): Promise<unknown> {
	writes++;
	const next = (inFlight.get(i) ?? Promise.resolve()).then(write, write);
	inFlight.set(i, next);
	return next;
}

function invalidate() {
	void dropCached("planner");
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

/**
 * Bumped by every write. A background refresh that started before a write
 * carries the old state, so it is dropped instead of undoing the write.
 */
let writes = 0;

type MissingAssignment = {
	id: number;
	name: string;
	due_at: string | null;
	course_id: number;
	points_possible: number | null;
	html_url: string;
	planner_override?: PlannerItem["planner_override"];
};

/**
 * Canvas's own list of work the student still owes, however old. Shaped
 * like planner items so everything downstream treats them alike.
 */
async function missingWork(): Promise<PlannerItem[]> {
	const list = await getAll<MissingAssignment>("/api/v1/users/self/missing_submissions?include[]=planner_overrides&filter[]=submittable&per_page=100");
	return list
		.filter((a) => a.due_at)
		.map((a) => ({
			course_id: a.course_id,
			plannable_type: "assignment",
			plannable_id: a.id,
			plannable_date: a.due_at!,
			plannable: { title: a.name, due_at: a.due_at, points_possible: a.points_possible, course_id: a.course_id },
			html_url: a.html_url,
			submissions: { submitted: false, excused: false, graded: false, missing: true },
			planner_override: a.planner_override ?? null,
		}));
}

/** Planner items plus older missing work the planner window doesn't reach, without duplicates. */
async function fetchPlanner(): Promise<PlannerItem[]> {
	const [window, missing] = await Promise.all([
		getAll<PlannerItem>(`/api/v1/planner/items?start_date=${day(-PLANNER_PAST_DAYS)}&end_date=${day(FUTURE_DAYS)}&per_page=100`),
		missingWork().catch(() => [] as PlannerItem[]),
	]);
	const seen = new Set(window.map((i) => `${i.plannable_type}:${i.plannable_id}`));
	return [...window, ...missing.filter((i) => !seen.has(`${i.plannable_type}:${i.plannable_id}`))];
}

export function loadPlanner(): Promise<PlannerItem[]> {
	const startedAt = writes;
	loading ??= cached(
		`planner:v2:${day(0)}`,
		// Paint from cache instantly, but refresh on (almost) every page: check
		// marks made in Canvas's own planner or the app should show up quickly.
		5_000,
		fetchPlanner,
		(fresh) => {
			if (writes !== startedAt) return false;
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
/** How long a checked item stays gray before collapsing; styles.css reads it as --kc-hold. */
const HOLD_MS = matchMedia("(prefers-reduced-motion: reduce)").matches ? 0 : 1000;
const COLLAPSE_MS = 300;
const LINGER_MS = HOLD_MS + COLLAPSE_MS;
document.documentElement.style.setProperty("--kc-hold", `${HOLD_MS}ms`);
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
	toggle(i: PlannerItem) {
		const done = !isDone(i);
		const shown = i.planner_override;
		i.planner_override = { id: shown?.id ?? 0, marked_complete: done };
		linger(i);
		emit();
		return serially(i, async () => {
			// The real override id, as left by whichever write finished last.
			const id = overrideIds.get(i) ?? shown?.id;
			try {
				const body = { plannable_type: i.plannable_type, plannable_id: i.plannable_id, marked_complete: done };
				const saved = (await (id ? send("PUT", `/api/v1/planner/overrides/${id}`, body) : send("POST", "/api/v1/planner/overrides", body))) as NonNullable<PlannerItem["planner_override"]>;
				overrideIds.set(i, saved.id);
				// A later click may already have flipped it back; it will write its own state.
				if (i.planner_override?.marked_complete === done) i.planner_override = saved;
				invalidate();
			} catch (e) {
				console.warn("[kierans-canvas] mark complete", e);
				// Back to what Canvas has: the old override, or none at all.
				i.planner_override = id ? { id, marked_complete: !done } : null;
				emit();
			}
		});
	},

	/**
	 * Announcements are "done" once read, the same flag behind Canvas's unread
	 * badges, so toggling one marks it read (or unread again) in Canvas.
	 */
	toggleRead(i: PlannerItem) {
		const course = courseOf(i);
		if (!course) return Promise.resolve();
		const read = i.plannable.read_state !== "read";
		i.plannable.read_state = read ? "read" : "unread";
		linger(i);
		emit();
		return serially(i, async () => {
			try {
				await send(read ? "PUT" : "DELETE", `/api/v1/courses/${course}/discussion_topics/${i.plannable_id}/read`);
				adjustUnreadBadge(course, read ? -1 : 1);
				invalidate();
			} catch (e) {
				console.warn("[kierans-canvas] mark read", e);
				i.plannable.read_state = read ? "unread" : "read";
				emit();
			}
		});
	},

	/** Renames or reschedules one of the user's own planner notes. */
	async updateNote(i: PlannerItem, patch: { title: string; date: Date }) {
		const before = { ...i.plannable, date: i.plannable_date };
		i.plannable.title = patch.title;
		i.plannable.todo_date = i.plannable_date = patch.date.toISOString();
		emit();
		writes++;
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

	/** Deletes one of the user's own planner notes, in Canvas too. */
	async deleteNote(i: PlannerItem) {
		const before = items;
		items = items.filter((x) => x !== i);
		emit();
		writes++;
		try {
			await send("DELETE", `/api/v1/planner_notes/${i.plannable_id}`);
			invalidate();
		} catch (e) {
			items = before;
			emit();
			throw e;
		}
	},

	/**
	 * A planner note, optionally linked to an assignment in its course. Canvas
	 * fills in the assignment's title when ours is blank, and allows only one
	 * note per assignment.
	 */
	async addNote(note: { title: string; date: Date; courseId?: string; assignmentId?: string }) {
		writes++;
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
