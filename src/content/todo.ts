import { saveSettings, type Settings } from "../shared/settings";
import { dueGroup, formatDueLong } from "../shared/time";
import { allCourses, cached, courseColors, courseIdFrom, getAll, isPast, type Course } from "./canvas";
import { h, keepFocus, onMutate, path, type Feature } from "./dom";
import { checkButton } from "./planner-ui";
import { progressWidget, type ProgressCourse } from "./rings";
import { icon } from "./icons";
import { closeOrphanedPreview, closePreview, previewOnHover } from "./preview";
import { courseOf, dueOf, isDone, loadPlanner, NEWS_TYPES, planner, TASK_TYPES, withinOverdueLimit, type PlannerItem } from "./planner";

type Tab = "tasks" | "news" | "done";

const RANGES: [number, string][] = [
	[7, "Week"],
	[14, "2 weeks"],
	[30, "Month"],
];

/**
 * A planner-backed To Do list that replaces Canvas's sidebar one. Same data
 * as Canvas's own list; check marks and custom to-dos are written back to the
 * Canvas planner, so nothing here lives only in this extension.
 */
export function betterTodo(get: () => Settings): Feature {
	const onlyCourse = courseIdFrom(location.pathname);
	let tab: Tab = "tasks";
	const collapsed = new Set<string>();
	let courses = new Map<string, Course>();
	let colors: Record<string, string> = {};
	let loaded = false;

	const body = h("div", { class: "kc-todo-body" });
	const tabs = h("div", { class: "kc-todo-tabs", role: "group", "aria-label": "Show" });
	const progress = h("div");
	const range = h("select", {
		class: "kc-todo-range",
		"data-key": "range",
		"aria-label": "How far ahead",
		onchange: (e: Event) => void saveSettings({ todoRange: Number((e.target as HTMLSelectElement).value) }),
	});
	const form = noteForm(() => [...courses.values()], onlyCourse);
	const add = h("button", { type: "button", class: "kc-todo-add", onclick: () => form.open() }, "+ Add task");
	const root = h(
		"section",
		{ id: "kc-todo", class: "kc-todo kc-keep", "aria-label": "To Do" },
		h("header", { class: "kc-todo-head" }, h("h2", {}, "To Do"), range),
		progress,
		tabs,
		body,
		add,
	);

	const color = (i: PlannerItem) => colors[`course_${courseOf(i)}`];
	const code = (i: PlannerItem) => {
		const id = courseOf(i);
		if (!id) return i.plannable_type === "planner_note" ? "To do" : (i.context_name ?? "");
		return courses.get(id)?.course_code ?? i.context_name ?? "";
	};

	const card = (i: PlannerItem, now: Date) => {
		const s = get();
		const due = dueOf(i);
		const done = isDone(i);
		const news = NEWS_TYPES.has(i.plannable_type);
		const late = !news && !done && due < now;
		const soon = !news && !done && due >= now && due.getTime() - now.getTime() <= 3 * 36e5;
		const pts = i.plannable.points_possible;
		const unread = news && i.plannable.read_state === "unread";
		const c = color(i);
		const note = i.plannable_type === "planner_note";
		const course = courseOf(i);
		// Notes are yours to edit; an assignment's pencil plans a task for it.
		const edit =
			note || (i.plannable_type === "assignment" && course)
				? h(
						"button",
						{
							type: "button",
							class: "kc-item-edit",
							title: note ? "Edit" : "Plan a task for this",
							"aria-label": note ? `Edit ${i.plannable.title}` : `Plan a task for ${i.plannable.title}`,
							onclick: (e: Event) => {
								e.preventDefault();
								e.stopPropagation();
								closePreview();
								form.open(note ? { note: i } : { courseId: course!, assignmentId: String(i.plannable_id) });
							},
						},
						icon("pencil"),
					)
				: null;
		const el = h(
			"article",
			{ class: `kc-item${(news ? !unread : done) ? " kc-item-done" : ""}`, style: c ? `--kc-c:${c}` : undefined },
			h(
				"div",
				{ class: "kc-item-top" },
				h("span", { class: "kc-item-course" }, code(i)),
				edit,
				checkButton(i),
			),
			(i.html_url ?? i.plannable.linked_object_html_url)
				? h("a", { class: "kc-item-title", href: (i.html_url ?? i.plannable.linked_object_html_url)!, title: i.plannable.title }, i.plannable.title)
				: h("span", { class: "kc-item-title", title: i.plannable.title }, i.plannable.title),
			h(
				"div",
				{ class: "kc-item-meta" },
				h(
					"span",
					{ class: `kc-due${late ? " kc-due-late" : ""}${soon ? " kc-due-soon" : ""}` },
					h("b", {}, news ? "Posted" : "Due"),
					" ",
					formatDueLong(due, now, { relative: s.relativeDates, use24h: s.use24h }),
				),
				pts ? h("span", {}, `${pts} pts`) : null,
			),
		);
		previewOnHover(el, i, code(i));
		return el;
	};

	const render = () => {
		keepFocus(root, renderNow);
		closeOrphanedPreview();
	};
	const renderNow = () => {
		const s = get();
		const now = new Date();
		const horizon = now.getTime() + s.todoRange * 864e5;
		const mine = planner.items.filter((i) => !onlyCourse || courseOf(i) === onlyCourse);
		const tasks = mine.filter((i) => TASK_TYPES.has(i.plannable_type) && dueOf(i).getTime() <= horizon);
		const counted = new Map<string, ProgressCourse>();
		const periodStart = new Date(now);
		periodStart.setHours(0, 0, 0, 0);
		for (const i of tasks) {
			const id = courseOf(i) ?? "other";
			const done = isDone(i);
			// Progress belongs to this period: completed history is out, while
			// overdue open work still counts if it survived the list's cutoff.
			if ((done && dueOf(i) < periodStart) || (!done && !withinOverdueLimit(i, s.overdueDays))) continue;
			const stat = counted.get(id) ?? { id, label: id === "other" ? "Other" : (courses.get(id)?.course_code ?? i.context_name ?? "Course"), color: colors[`course_${id}`] ?? "var(--kc-t-accent)", done: 0, total: 0 };
			stat.total++;
			if (done) stat.done++;
			counted.set(id, stat);
		}
		progress.replaceChildren(...(s.todoRings && loaded ? [progressWidget([...counted.values()].sort((a, b) => b.total - a.total || a.label.localeCompare(b.label)))] : []));
		const open = tasks.filter((i) => (!isDone(i) || planner.wasToggled(i)) && withinOverdueLimit(i, s.overdueDays));
		// Checked-off tasks and read announcements, newest first, so either can be undone.
		const done = [
			...tasks.filter((i) => isDone(i) || (planner.wasToggled(i) && tab === "done")),
			...mine.filter((i) => NEWS_TYPES.has(i.plannable_type) && (i.plannable.read_state === "read" || (planner.wasToggled(i) && tab === "done"))),
		].sort(
			(a, b) => dueOf(b).getTime() - dueOf(a).getTime(),
		);
		// Unread only, newest first; reading one clears it like checking off a task.
		const isUnread = (i: PlannerItem) => i.plannable.read_state === "unread" || planner.wasToggled(i);
		const news = mine
			.filter((i) => NEWS_TYPES.has(i.plannable_type) && isUnread(i))
			.sort((a, b) => Number(isUnread(b)) - Number(isUnread(a)) || dueOf(b).getTime() - dueOf(a).getTime());
		const unread = news.filter((i) => i.plannable.read_state === "unread").length;
		const pending = open.filter((i) => !isDone(i)).length;

		range.replaceChildren(...RANGES.map(([days, label]) => h("option", { value: String(days), selected: s.todoRange === days }, label)));
		const tabDefs: [Tab, string, number][] = [
			["news", "News", unread],
			["tasks", "Tasks", pending],
			["done", "Done", 0],
		];
		tabs.replaceChildren(
			...tabDefs.map(([id, label, count]) =>
				h(
					"button",
					{ type: "button", "data-key": `tab:${id}`, "aria-pressed": String(tab === id), onclick: () => ((tab = id), render()) },
					label,
					count ? h("span", { class: "kc-todo-count" }, String(count)) : null,
				),
			),
		);

		if (!loaded) return void body.replaceChildren(h("p", { class: "kc-todo-empty" }, "Loading…"));
		const list = tab === "tasks" ? open : tab === "news" ? news : done;
		if (!list.length) {
			const empty = { tasks: "Nothing due", news: "No unread announcements", done: "Nothing checked off yet" }[tab];
			return void body.replaceChildren(h("p", { class: "kc-todo-empty" }, empty));
		}
		const leavingHere = (i: PlannerItem) => planner.wasToggled(i) && (tab === "done" ? !isDone(i) && i.plannable.read_state !== "read" : true);
		if (tab !== "tasks")
			return void body.replaceChildren(
				h("div", { class: "kc-group-items" }, ...list.map((i) => h("div", { class: `kc-item-slot${leavingHere(i) ? " kc-leaving" : ""}` }, h("div", { class: "kc-collapse" }, card(i, now))))),
			);

		// Group by when it is due. Map keeps first-seen order, which is due order.
		const groups = new Map<string, PlannerItem[]>();
		for (const i of [...list].sort((a, b) => dueOf(a).getTime() - dueOf(b).getTime())) {
			const g = dueGroup(dueOf(i), now);
			groups.set(g, [...(groups.get(g) ?? []), i]);
		}
		body.replaceChildren(
			...[...groups].map(([name, items]) => {
				const closed = collapsed.has(name);
				const leaving = items.every((i) => planner.wasToggled(i) && isDone(i));
				return h(
					"div",
					{ class: `kc-group${leaving ? " kc-leaving" : ""}` },
					h(
						"div",
						{ class: "kc-collapse" },
						h(
							"button",
							{
								type: "button",
								class: "kc-group-head",
								"data-key": `group:${name}`,
								"aria-expanded": String(!closed),
								onclick: () => {
									if (closed) collapsed.delete(name);
									else collapsed.add(name);
									render();
								},
							},
							name,
						),
						closed
							? null
							: h(
									"div",
									{ class: "kc-group-items" },
									...items.map((i) => h("div", { class: `kc-item-slot${planner.wasToggled(i) && isDone(i) ? " kc-leaving" : ""}` }, h("div", { class: "kc-collapse" }, card(i, now)))),
								),
					),
				);
			}),
			// Insert the empty state now, beneath the collapsing group, rather
			// than replacing the group with it after its height finishes animating.
			...(list.every((i) => planner.wasToggled(i) && isDone(i)) ? [h("p", { class: "kc-todo-empty" }, "Nothing due")] : []),
		);
	};

	/**
	 * First in the right sidebar, above the school logo, course buttons, and
	 * feedback. Waits for Canvas's own list, which tells us this page has a
	 * To Do at all.
	 */
	// Data loads only on pages with a To Do, not on every page.
	let loading = false;
	const load = () => {
		if (loading) return;
		loading = true;
		Promise.all([loadPlanner(), allCourses().catch(() => [] as Course[]), courseColors().catch(() => ({}))]).then(([, cs, cols]) => {
			courses = new Map(cs.map((c) => [String(c.id), c]));
			colors = cols;
			loaded = true;
			render();
			mount();
		});
	};

	// The dashboard's sidebar arrives by XHR and paints a moment before Canvas
	// mounts its To Do in it, so there we go in as soon as the sidebar lands.
	const dashboard = ["/", "/dashboard"].includes(path());
	const mount = () => {
		const side = dashboard
			? document.querySelector("#right-side:has(> :not(.placeholder))")
			: document.querySelector(".Sidebar__TodoListContainer")?.closest("#right-side");
		if (!side || side.firstElementChild === root) return;
		load();
		// Going in empty and then filling up would push the sidebar down twice.
		if (!loaded) return;
		side.prepend(root);
		// The modal lives on <body>: if Canvas re-renders the sidebar and we move
		// back into it, an open dialog must not be dragged out of the top layer.
		if (!form.el.isConnected) document.body.append(form.el);
	};

	// Pages that almost always have one: be ready before Canvas draws it.
	if (dashboard || /^\/courses\/\d+$/.test(path())) load();
	const unsubscribe = planner.subscribe(render);
	const stop = onMutate(mount, "todo-mount");
	render();
	// "Due today" and overdue red go stale on a tab left open; refresh them.
	const tick = setInterval(() => loaded && !document.hidden && render(), 60_000);
	const onVisible = () => !document.hidden && loaded && render();
	document.addEventListener("visibilitychange", onVisible);

	return {
		stop() {
			stop();
			unsubscribe();
			clearInterval(tick);
			document.removeEventListener("visibilitychange", onVisible);
			closePreview();
			root.remove();
			form.el.remove();
		},
		update: render,
	};
}

type Assignment = { id: number; name: string; due_at: string | null; html_url: string; submission?: { workflow_state: string; excused?: boolean } };

const toLocalInput = (d: Date) => new Date(d.getTime() - d.getTimezoneOffset() * 6e4).toISOString().slice(0, 16);

/** The course's assignments still worth planning for: not yet turned in, and undated, upcoming, or recently overdue. */
function plannable(courseId: string): Promise<Assignment[]> {
	return cached(`assignments:${courseId}`, 5 * 60_000, async () => {
		const all = await getAll<Assignment>(`/api/v1/courses/${courseId}/assignments?order_by=due_at&include[]=submission&per_page=100`);
		const since = Date.now() - 7 * 864e5;
		return all
			.filter((a) => !a.due_at || Date.parse(a.due_at) >= since)
			.filter((a) => !a.submission?.excused && !["submitted", "graded", "pending_review"].includes(a.submission?.workflow_state ?? ""))
			.sort((a, b) => (a.due_at ? Date.parse(a.due_at) : Infinity) - (b.due_at ? Date.parse(b.due_at) : Infinity));
	});
}

/** Creates Canvas planner notes, Canvas's own personal to-dos, optionally tied to an assignment. */
function noteForm(courses: () => Course[], onlyCourse: string | null) {
	const title = h("input", { type: "text", placeholder: "What needs doing?", "aria-label": "Title" });
	const when = h("input", { type: "datetime-local", required: true, "aria-label": "Due" });
	const course = h("select", { "aria-label": "Course" });
	const link = h("select", { "aria-label": "For assignment", hidden: true });
	const error = h("p", { class: "kc-todo-error" });
	let assignments: Assignment[] = [];
	let dateTouched = false;
	/** Set while editing an existing note; the form then saves instead of adding. */
	let editing: PlannerItem | null = null;
	const submit = h("button", { type: "submit", class: "kc-btn kc-btn-primary" }, "Add");
	const remove = h(
		"button",
		{
			type: "button",
			class: "kc-btn kc-btn-danger",
			hidden: true,
			onclick: async () => {
				if (!editing) return;
				try {
					await planner.deleteNote(editing);
					close();
				} catch (err) {
					error.textContent = `Canvas didn't delete it: ${(err as Error).message}`;
				}
			},
		},
		"Delete",
	);

	const close = () => el.close();

	// Each load supersedes the last, so quick reopens never append twice.
	let request = 0;
	const loadAssignments = async (select?: string) => {
		const mine = ++request;
		link.replaceChildren(h("option", { value: "" }, "Not for an assignment"));
		link.hidden = !course.value || !!editing;
		assignments = [];
		if (!course.value) return;
		const found = await plannable(course.value).catch(() => []);
		if (mine !== request) return;
		assignments = found;
		link.append(
			...assignments.map((a) =>
				h("option", { value: String(a.id), selected: String(a.id) === select }, a.due_at ? `${a.name} · ${new Date(a.due_at).toLocaleDateString(undefined, { month: "short", day: "numeric" })}` : a.name),
			),
		);
		if (select) pickAssignment();
	};

	const pickAssignment = () => {
		const a = assignments.find((x) => String(x.id) === link.value);
		title.placeholder = a ? a.name : "What needs doing?";
		if (a?.due_at && !dateTouched) when.value = toLocalInput(new Date(a.due_at));
	};

	const heading = h("h2", { id: "kc-task-heading" }, "New task");
	const form = h(
		"form",
		{ class: "kc-todo-form", method: "dialog" },
		heading,
		title,
		h("div", { class: "kc-todo-form-row" }, when, course),
		link,
		error,
		h(
			"div",
			{ class: "kc-todo-form-row kc-todo-form-actions" },
			remove,
			h("button", { type: "button", class: "kc-btn", onclick: () => close() }, "Cancel"),
			submit,
		),
	);
	// The platform's own modal: focus trapping, Escape, and the top layer for free.
	const el = h("dialog", { class: "kc-todo-dialog kc-keep", "aria-labelledby": "kc-task-heading" }, form);
	el.addEventListener("click", (e) => {
		if (e.target === el) close(); // a click on the backdrop
	});
	el.addEventListener("close", () => {
		form.reset();
		error.textContent = "";
		link.hidden = true;
		editing = null;
	});
	course.addEventListener("change", () => void loadAssignments());
	link.addEventListener("change", pickAssignment);
	when.addEventListener("input", () => (dateTouched = true));

	form.addEventListener("submit", async (e) => {
		e.preventDefault();
		const name = title.value.trim();
		if (editing) {
			if (!name) return title.focus();
			try {
				await planner.updateNote(editing, { title: name, date: new Date(when.value) });
				close();
			} catch (err) {
				error.textContent = `Canvas didn't take it: ${(err as Error).message}`;
			}
			return;
		}
		if (!name && !link.value) {
			error.textContent = "Give it a title, or pick an assignment.";
			return title.focus();
		}
		try {
			await planner.addNote({ title: name, date: new Date(when.value), courseId: course.value || undefined, assignmentId: link.value || undefined });
			close();
		} catch (err) {
			const msg = (err as Error).message;
			error.textContent = /^400\b/.test(msg) && link.value ? "That assignment already has a task linked to it." : `Canvas didn't take it: ${msg}`;
		}
	});

	return {
		el,
		/**
		 * Blank for a new task; `assignment` pre-links one ("plan for this");
		 * `note` edits an existing note in place.
		 */
		open(opts: { courseId?: string; assignmentId?: string; note?: PlannerItem } = {}) {
			editing = opts.note ?? null;
			const due = new Date(Date.now() + 864e5);
			due.setHours(23, 59, 0, 0);
			when.value = toLocalInput(editing ? dueOf(editing) : due);
			title.value = editing?.plannable.title ?? "";
			dateTouched = !!editing;
			title.placeholder = "What needs doing?";
			submit.textContent = editing ? "Save" : "Add task";
			remove.hidden = !editing;
			heading.textContent = editing ? "Edit task" : opts.assignmentId ? "Plan a task" : "New task";
			const pick = opts.courseId ?? (editing ? courseOf(editing) : null) ?? onlyCourse;
			course.disabled = !!editing;
			course.replaceChildren(
				h("option", { value: "" }, "No course"),
				...courses()
					// An existing task still names its course, even after that course ends.
					.filter((c) => c.enrollments?.some((e) => e.type === "student") && (!isPast(c) || String(c.id) === pick))
					.map((c) => h("option", { value: String(c.id), selected: String(c.id) === pick }, c.course_code)),
			);
			void loadAssignments(opts.assignmentId);
			el.showModal();
			title.focus();
		},
	};
}
