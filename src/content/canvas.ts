/**
 * Talks to Canvas's REST API with the user's own session, exactly like
 * Canvas's frontend does. No tokens, no servers of ours.
 */

// Firefox content scripts need the page's fetch to carry Canvas's cookies.
const pageFetch: typeof fetch = (globalThis as any).content?.fetch?.bind((globalThis as any).content) ?? fetch.bind(globalThis);

function csrfToken(): string {
	const m = /(?:^|;\s*)_csrf_token=([^;]+)/.exec(document.cookie);
	return m ? decodeURIComponent(m[1]!) : "";
}

function nextLink(header: string | null): string | null {
	if (!header) return null;
	const m = /<([^>]+)>;\s*rel="next"/.exec(header);
	return m ? m[1]! : null;
}

/** The one fetch every call goes through: non-OK answers throw the same way. */
async function request(path: string, init: RequestInit): Promise<Response> {
	const res = await pageFetch(path, init);
	if (!res.ok) throw new Error(`${res.status} ${path}`);
	return res;
}

/** Parsed in our realm: the page's res.json() hands back page-realm objects,
 * and Firefox blocks the writes we later do onto those. */
async function json<T>(res: Response): Promise<T> {
	return JSON.parse(await res.text()) as T;
}

/** GETs a list endpoint and follows Canvas's Link-header pagination. */
export async function getAll<T>(path: string): Promise<T[]> {
	const out: T[] = [];
	let url: string | null = path;
	while (url) {
		const res = await request(url, { headers: { accept: "application/json" }, credentials: "same-origin" });
		out.push(...(await json<T[]>(res)));
		url = nextLink(res.headers.get("link"));
	}
	return out;
}

export async function get<T>(path: string): Promise<T> {
	const res = await request(path, { headers: { accept: "application/json" }, credentials: "same-origin" });
	return json<T>(res);
}

export async function send(method: "PUT" | "POST" | "DELETE", path: string, body?: unknown): Promise<unknown> {
	const res = await request(path, {
		method,
		credentials: "same-origin",
		headers: { accept: "application/json", "content-type": "application/json", "x-csrf-token": csrfToken() },
		body: body === undefined ? undefined : JSON.stringify(body),
	});
	return res.status === 204 ? null : json(res);
}

/**
 * Where API answers are cached. The extension's own session storage is
 * shared by every Canvas tab (a new tab starts warm), private to the
 * extension, kept in memory, and cleared when the browser closes. Where a
 * browser does not let content scripts use it, each tab's sessionStorage
 * stands in.
 */
type Entry<T> = { at: number; value: T };
const sessionArea: chrome.storage.StorageArea | undefined = globalThis.chrome?.storage?.session;
const scope = `kc:cache:${location.origin}:`;

async function readCache<T>(key: string): Promise<Entry<T> | null> {
	try {
		if (sessionArea) return ((await sessionArea.get(scope + key))[scope + key] as Entry<T> | undefined) ?? null;
	} catch {}
	try {
		return JSON.parse(sessionStorage.getItem(scope + key) ?? "null");
	} catch {
		return null;
	}
}

function writeCache(key: string, value: unknown) {
	const entry = { at: Date.now(), value };
	const fallback = () => {
		try {
			sessionStorage.setItem(scope + key, JSON.stringify(entry));
		} catch {
			// Quota or private mode: the data is still good, just not cached.
		}
	};
	if (!sessionArea) return fallback();
	sessionArea.set({ [scope + key]: entry }).catch(fallback);
}

/** Drops every cached answer whose key starts with `prefix`, in this Canvas. */
export async function dropCached(prefix: string) {
	for (const k of Object.keys(sessionStorage)) if (k.startsWith(scope + prefix)) sessionStorage.removeItem(k);
	try {
		if (!sessionArea) return;
		const all = await sessionArea.get(null);
		const keys = Object.keys(all).filter((k) => k.startsWith(scope + prefix));
		if (keys.length) await sessionArea.remove(keys);
	} catch {}
}

/** Loads in progress, so two features asking at once share one request. */
const inFlight = new Map<string, Promise<unknown>>();

/**
 * Stale-while-revalidate: paint instantly from the last answer, then
 * refresh. Dashboards feel slow when grades pop in late. `onFresh` may
 * return false to reject a refresh that lost a race with a write; it is
 * then neither applied nor cached.
 */
export async function cached<T>(key: string, maxAgeMs: number, load: () => Promise<T>, onFresh?: (v: T) => boolean | void): Promise<T> {
	const shared = <V>(fn: () => Promise<V>): Promise<V> => {
		let p = inFlight.get(key) as Promise<V> | undefined;
		if (!p) {
			p = fn().finally(() => inFlight.delete(key));
			inFlight.set(key, p);
		}
		return p;
	};
	const hit = await readCache<T>(key);
	if (hit) {
		if (Date.now() - hit.at > maxAgeMs) {
			shared(load)
				.then((v) => {
					if (onFresh?.(v) !== false) writeCache(key, v);
				})
				.catch(() => {});
		}
		return hit.value;
	}
	return shared(async () => {
		const value = await load();
		writeCache(key, value);
		return value;
	});
}

export type Enrollment = {
	type: string;
	computed_final_score?: number | null;
	computed_final_grade?: string | null;
	computed_current_score?: number | null;
	computed_current_grade?: string | null;
	computed_current_letter_grade?: string | null;
	current_period_computed_current_score?: number | null;
	current_period_computed_current_grade?: string | null;
	multiple_grading_periods_enabled?: boolean;
};

export type Term = { id: number; name: string; start_at: string | null; end_at: string | null };

export type Course = {
	id: number;
	name: string;
	course_code: string;
	hide_final_grades?: boolean;
	enrollments?: Enrollment[];
	term?: Term;
	start_at?: string | null;
	end_at?: string | null;
	concluded?: boolean;
	syllabus_body?: string | null;
	apply_assignment_group_weights?: boolean;
	/** Set when the course has its own letter-grade scheme; `grading_scheme` is only trustworthy then. */
	grading_standard_id?: number | null;
	grading_scheme?: [string, number][];
};

/** The score Canvas itself shows the student, honoring grading periods. */
export function studentGrade(course: Course): { score: number | null; letter: string | null } | null {
	if (course.hide_final_grades) return null;
	const e = course.enrollments?.find((x) => x.type === "student");
	if (!e) return null;
	if (e.multiple_grading_periods_enabled && e.current_period_computed_current_score != null) {
		return { score: e.current_period_computed_current_score, letter: e.current_period_computed_current_grade ?? null };
	}
	if (e.computed_current_score == null) return null;
	return { score: e.computed_current_score, letter: e.computed_current_letter_grade ?? e.computed_current_grade ?? null };
}

/**
 * Every course the user has been a student in, past terms included. Canvas
 * only lists concluded enrollments when asked, so ask both ways and merge.
 */
export function allCourses(): Promise<Course[]> {
	return cached("allCourses:v2", 5 * 60_000, async () => {
		const base = "/api/v1/courses?include[]=total_scores&include[]=term&include[]=concluded&include[]=grading_scheme&per_page=100";
		const lists = await Promise.all([getAll<Course>(base), getAll<Course>(`${base}&enrollment_state=completed`).catch(() => [])]);
		const byId = new Map<number, Course>();
		for (const c of lists.flat()) if (c.enrollments?.some((e) => e.type === "student")) byId.set(c.id, c);
		return [...byId.values()];
	});
}

/** A course whose term (or the course itself) is over. Its final score is the real one. */
export function isPast(c: Course, now = new Date()): boolean {
	const end = c.term?.end_at ?? c.end_at;
	return !!c.concluded || (!!end && new Date(end) < now);
}

/**
 * The grade that counts toward GPA: for finished courses, Canvas's final
 * score (missing work counts as zero); for current ones, the running score
 * Canvas shows the student.
 */
export function gpaGrade(c: Course): { score: number | null; letter: string | null } | null {
	if (!isPast(c)) return studentGrade(c);
	if (c.hide_final_grades) return null;
	const e = c.enrollments?.find((x) => x.type === "student");
	if (e?.computed_final_score == null) return null;
	return { score: e.computed_final_score, letter: e.computed_final_grade ?? null };
}

export function courseColors(): Promise<Record<string, string>> {
	return cached("colors", 5 * 60_000, async () => (await get<{ custom_colors: Record<string, string> }>("/api/v1/users/self/colors")).custom_colors);
}

export function courseIdFrom(href: string | null | undefined): string | null {
	const m = /\/courses\/(\d+)/.exec(href ?? "");
	return m ? m[1]! : null;
}
