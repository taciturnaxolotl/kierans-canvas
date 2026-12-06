import type { GradeStep } from "./settings";

export type GpaCourse = {
	/** Percent score, or null when Canvas has no grade yet. */
	score: number | null;
	/** Letter grade: the user's override, or the course's own grading scheme. */
	letter: string | null;
	credits: number;
	/** This course's own percent cutoffs, when known. Otherwise the scale's defaults. */
	cutoffs?: Cutoff[] | null;
};

export function stepFor(score: number, scale: GradeStep[], cutoffs?: Cutoff[] | null): GradeStep | undefined {
	if (!cutoffs?.length) return [...scale].sort((a, b) => b.min - a.min).find((s) => score >= s.min);
	// The course decides the letter; the school decides what it is worth.
	const hit = [...cutoffs].sort((a, b) => b.min - a.min).find((c) => score >= c.min);
	return hit && letterStep(hit.letter, scale);
}

/** A letter's step on the scale. A course's "A+" on a scale without one counts as an A. */
function letterStep(letter: string, scale: GradeStep[]): GradeStep | undefined {
	const want = letter.trim().toUpperCase();
	return scale.find((s) => s.letter.toUpperCase() === want) ?? scale.find((s) => s.letter.toUpperCase() === want.replace(/[+-]$/, ""));
}

/**
 * A letter wins over the score; it is either the teacher's grading scheme or
 * the user copying their transcript. The scale only covers courses without one.
 */
export function gradeFor(course: GpaCourse, scale: GradeStep[]): GradeStep | undefined {
	if (course.letter) {
		const own = letterStep(course.letter, scale);
		if (own) return own;
	}
	if (course.score === null) return undefined;
	return stepFor(course.score, scale, course.cutoffs);
}

type Tally = { points: number; credits: number };

function tally(courses: GpaCourse[], scale: GradeStep[]): Tally {
	let points = 0;
	let credits = 0;
	for (const c of courses) {
		const step = gradeFor(c, scale);
		if (!step || c.credits <= 0) continue;
		points += step.points * c.credits;
		credits += c.credits;
	}
	return { points, credits };
}

export type Prior = { gpa: number; credits: number };

export type GpaResult = { gpa: number | null; credits: number; cumulative: number | null; cumulativeCredits: number };

export function computeGpa(courses: GpaCourse[], scale: GradeStep[], prior: Prior = { gpa: 0, credits: 0 }): GpaResult {
	const { points, credits } = tally(courses, scale);
	const cumulativeCredits = credits + prior.credits;
	return {
		gpa: credits > 0 ? points / credits : null,
		credits,
		cumulative: cumulativeCredits > 0 ? (points + prior.gpa * prior.credits) / cumulativeCredits : null,
		cumulativeCredits,
	};
}

export type TermGpa = { name: string; gpa: number | null; credits: number; cumulative: number | null; cumulativeCredits: number };

/** Term by term, oldest first, with the running cumulative GPA after each one. */
export function termHistory(terms: { name: string; courses: GpaCourse[] }[], scale: GradeStep[], prior: Prior = { gpa: 0, credits: 0 }): TermGpa[] {
	let points = prior.gpa * prior.credits;
	let credits = prior.credits;
	return terms.map((t) => {
		const term = tally(t.courses, scale);
		points += term.points;
		credits += term.credits;
		return {
			name: t.name,
			gpa: term.credits > 0 ? term.points / term.credits : null,
			credits: term.credits,
			cumulative: credits > 0 ? points / credits : null,
			cumulativeCredits: credits,
		};
	});
}

/**
 * Credit hours as a syllabus states them, however the school counts them:
 * "3.0 credits will be earned", "(3 credits)", "Credit Hours: 3", "4 units",
 * "3 semester hours", "ECTS credits: 6". The first statement wins, which
 * skips later asides like "if you take this for 2 credits", and "extra
 * credit" never counts.
 */
export function parseCredits(text: string): number | null {
	const clean = text.replace(/\s+/g, " ").replace(/extra[\s-]+credit/gi, "");
	const n = String.raw`(\d{1,2}(?:\.\d+)?)`;
	const unit = String.raw`(?:credit|cr\.?|unit|semester[\s-]+hour|sem\.?\s*hrs?|s\.?h\.?(?=\s|$))`;
	const patterns = [
		// "3 credits", "3.0 credit hours", "4 units", "3 semester hours", "3 cr. hrs."
		new RegExp(String.raw`(?<![\d.])${n}\s*(?:-\s*)?(?:semester\s+|quarter\s+|ects\s+)?${unit}(?:s|\s*hours?|\s*hrs?\.?)?\b`, "i"),
		// "Credits: 3", "Credit Hours: 3", "Units: 5", "ECTS credits: 6"
		new RegExp(String.raw`\b(?:credits?|credit\s+hours?|units?|semester\s+hours?)\s*[:=\-]?\s*${n}(?![\d.]*\s*%)`, "i"),
	];
	let best: { at: number; value: number } | null = null;
	for (const re of patterns) {
		const m = re.exec(clean);
		if (!m) continue;
		const value = parseFloat(m[1]!);
		if (value > 12) continue;
		if (!best || m.index < best.at) best = { at: m.index, value };
	}
	return best?.value ?? null;
}

/**
 * Some instructors hide Canvas's course total and post the grade as an
 * assignment instead, named however they like: "Current Grade", "Course
 * Grade (%)", "Pct Grade", "Grade to Date", "Total Points". Given a
 * course's scored assignments, returns the one that most looks like that.
 * Only short names count, so "Grade Reflection Essay" never does; a wrong
 * guess is worse than asking.
 */
export function gradeLikeAssignment<T extends { name: string }>(assignments: T[]): T | undefined {
	const words = (name: string) => name.replace(/\(.*?\)|[%#:]/g, " ").trim().split(/[\s_-]+/).filter(Boolean);
	const short = (name: string) => words(name).length <= 4;
	const ranks: ((name: string) => boolean)[] = [
		// "Current Grade", "Overall Course Grade", "Psnt Grade", "Grade to Date"
		(n) => short(n) && (/\bgrade$/i.test(words(n).join(" ")) || /^grade (?:to date|so far|overall)$/i.test(words(n).join(" "))),
		// "Total Points", "Tot Pts", "Ttl Score", "Running Total", "Cumulative Points"; not "Bonus Points"
		(n) => short(n) && /^(?:t[otal]{1,4}|running|cumulative|overall) (?:points?|pts|total|score)$|^points? total$/i.test(words(n).join(" ")),
	];
	for (const rank of ranks) {
		const hit = assignments.find((a) => rank(a.name));
		if (hit) return hit;
	}
	return undefined;
}

/**
 * Last resort when a syllabus says nothing: real catalog courses look like
 * "CS-2210-01" and count for 3; orientations and sandboxes count for 0.
 */
export function defaultCredits(courseCode: string): number {
	return /^[A-Z]{2,5}[\s-]?\d{3,4}/.test(courseCode.trim()) ? 3 : 0;
}

export type Cutoff = { letter: string; min: number };

const LETTER_ORDER = ["A+", "A", "A-", "B+", "B", "B-", "C+", "C", "C-", "D+", "D", "D-", "F"];

/**
 * A syllabus's letter-grade table, in the shapes instructors write it:
 * "93-100% A …", "A 94-100% …", "A = 93-100", "A: 90% and above",
 * "90%+ A", or with a points column, "A 4.0 94-100". A table is accepted
 * only if its letters run in order with falling cutoffs, so prose like
 * "you need a 90 for an A" can never pass. Text near a grading heading is
 * tried first, then the whole syllabus.
 */
export function parseCutoffs(text: string): Cutoff[] | null {
	const clean = text.replace(/\s+/g, " ").replace(/[–—]/g, "-");
	const heads = clean.matchAll(/grad(?:ing|e)s?\s*(?:scale|distribution|breakdown|system|criteria|policy)?|letter\s+grades?/gi);
	for (const head of heads) {
		const found = cutoffsIn(clean.slice(head.index, head.index + 800));
		if (found) return found;
	}
	// No heading, or a heading we don't know: try wherever an A row starts.
	const aRow = /(?<![A-Za-z0-9])A\+?\s*[:=]?\s*(?:\d\.\d+\s+)?9\d|9\d(?:\.\d+)?\s*%?\s*(?:-\s*100\s*%?|\+)?\s*[:=]?\s*A\b/g;
	for (const row of clean.matchAll(aRow)) {
		const found = cutoffsIn(clean.slice(row.index, row.index + 600));
		if (found) return found;
	}
	return null;
}

function cutoffsIn(window: string): Cutoff[] | null {
	const num = String.raw`(\d{2}(?:\.\d+)?)\s*%?`;
	// What may trail a cutoff: a range end, "and above", "+", "or higher".
	const tail = String.raw`(?:\s*-\s*\d{2,3}(?:\.\d+)?\s*%?|\s*\+|\s*(?:and|or)\s+(?:above|higher|better|up))?`;
	const letter = String.raw`(A\+|[A-D][+-]?|F)(?![A-Za-z0-9])`;
	const sep = String.raw`\s*[:=]?\s*`;
	const shapes = [
		// number first: "93-100% A", "90%+ A", "93 A"
		{ re: new RegExp(`${num}${tail}${sep}${letter}`, "g"), get: (m: RegExpExecArray) => [m[2]!, m[1]!] },
		// letter first: "A 94-100%", "A = 93-100", "A: 90% and above", "A 4.0 94-100", "A+ 97"
		{ re: new RegExp(`(?<![A-Za-z0-9])${letter}${sep}(?:\\d\\.\\d+\\s+)?${num}`, "g"), get: (m: RegExpExecArray) => [m[1]!, m[2]!] },
	];

	const reads = shapes.map(({ re, get }) => {
		const out: Cutoff[] = [];
		let first = Infinity;
		for (const m of window.matchAll(re)) {
			const [l, n] = get(m);
			if (out.some((c) => c.letter === l)) break;
			first = Math.min(first, m.index!);
			// "<60 F", "F = below 70", "Below 60% F": everything under the last cutoff.
			out.push({ letter: l!, min: l === "F" ? 0 : parseFloat(n!) });
		}
		return { out, first };
	});

	const valid = (cs: Cutoff[]) =>
		cs.length >= 4 &&
		cs.every((c, i) => i === 0 || (LETTER_ORDER.indexOf(c.letter) > LETTER_ORDER.indexOf(cs[i - 1]!.letter) && c.min < cs[i - 1]!.min));

	// The shape that starts the table is the one the instructor wrote.
	const pick = reads.filter((r) => valid(r.out)).sort((a, b) => a.first - b.first)[0];
	if (!pick) return null;
	const cs = pick.out;
	if (!cs.some((c) => c.letter === "F")) cs.push({ letter: "F", min: 0 });
	return cs;
}
