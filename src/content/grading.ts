import { gradeLikeAssignment, parseCredits, parseCutoffs, type Cutoff } from "../shared/gpa";
import type { Settings } from "../shared/settings";
import { cached, getAll, gpaGrade, type Course } from "./canvas";

/**
 * How a course's grade is decided, shared by the Grades page and the
 * dashboard cards so both always agree: which score counts, and which
 * cutoffs turn it into a letter.
 */

export type ScoredAssignment = { id: number; name: string; pct: number };
export type CutoffSource = "canvas" | "syllabus" | "default";

export type SyllabusFacts = { credits: number | null; cutoffs: Cutoff[] | null };

const SYLLABUS_KEY = "kc:syllabus:v4";

export function readSyllabusCache(): Record<string, SyllabusFacts> {
	try {
		return JSON.parse(localStorage.getItem(SYLLABUS_KEY) ?? "{}");
	} catch {
		return {};
	}
}

/**
 * Canvas never stores credit hours, and only some courses give Canvas their
 * grading scale, but nearly every syllabus states both. We read each
 * syllabus once and remember what it said (or that it said nothing).
 */
export async function syllabusFacts(courses: Course[]): Promise<Record<string, SyllabusFacts>> {
	const cache = readSyllabusCache();
	if (courses.every((c) => String(c.id) in cache)) return cache;
	const base = "/api/v1/courses?include[]=syllabus_body&per_page=100";
	const lists = await Promise.all([getAll<Course>(base), getAll<Course>(`${base}&enrollment_state=completed`).catch(() => [])]);
	for (const c of lists.flat()) {
		const text = new DOMParser().parseFromString(c.syllabus_body ?? "", "text/html").body.textContent ?? "";
		cache[String(c.id)] = { credits: parseCredits(text), cutoffs: parseCutoffs(text) };
	}
	// Courses we could not read at all: remember that too, so we stop asking.
	for (const c of courses) cache[String(c.id)] ??= { credits: null, cutoffs: null };
	localStorage.setItem(SYLLABUS_KEY, JSON.stringify(cache));
	return cache;
}

/**
 * For courses where Canvas shows no total: every assignment with a score,
 * as a percent. Some instructors post the course grade as one of these.
 */
export function scoredAssignments(courseId: number): Promise<ScoredAssignment[]> {
	type A = { id: number; name: string; points_possible: number | null; submission?: { score: number | null } };
	return cached(`scored:${courseId}`, 10 * 60_000, async () =>
		(await getAll<A>(`/api/v1/courses/${courseId}/assignments?include[]=submission&per_page=100`))
			.filter((a) => a.points_possible && a.submission?.score != null)
			.map((a) => ({ id: a.id, name: a.name, pct: (a.submission!.score! / a.points_possible!) * 100 })),
	);
}

export function isRealTerm(c: Course): boolean {
	return !!c.term?.start_at && !/default term/i.test(c.term.name);
}

function canvasCutoffs(c: Course): Cutoff[] | null {
	if (!c.grading_standard_id || !c.grading_scheme?.length) return null;
	return c.grading_scheme.map(([letter, value]) => ({ letter, min: Math.round(value * 10000) / 100 }));
}

export type Facts = { syllabus: Record<string, SyllabusFacts>; scored: Map<string, ScoredAssignment[]> };

export type Resolved = {
	/** Canvas's total, or the assignment the instructor posts the course grade in. */
	grade: { score: number | null; letter: string | null } | null;
	fromAssignment: ScoredAssignment | null;
	candidates: ScoredAssignment[];
	/** The user's letter, else the course scheme's. */
	letter: string | null;
	cutoffs: Cutoff[] | null;
	cutoffSource: CutoffSource;
};

export function resolveGrade(course: Course, s: Settings, facts: Facts): Resolved {
	const id = String(course.id);
	let grade = gpaGrade(course);
	const candidates = grade ? [] : (facts.scored.get(id) ?? []);
	const chosen = s.gpaSources[id];
	const fromAssignment = chosen === "none" ? null : (candidates.find((a) => String(a.id) === chosen) ?? (chosen ? null : gradeLikeAssignment(candidates)) ?? null);
	if (fromAssignment) grade = { score: Math.round(fromAssignment.pct * 100) / 100, letter: null };

	const fromCanvas = canvasCutoffs(course);
	const syllabus = facts.syllabus[id];
	const [cutoffs, cutoffSource]: [Cutoff[] | null, CutoffSource] = fromCanvas ? [fromCanvas, "canvas"] : syllabus?.cutoffs ? [syllabus.cutoffs, "syllabus"] : [null, "default"];

	return { grade, fromAssignment, candidates, letter: s.gpaLetters[id] || grade?.letter || null, cutoffs, cutoffSource };
}
