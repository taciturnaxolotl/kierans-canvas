/**
 * Course grade math, the way Canvas does it, so "what if" answers match the
 * total Canvas shows. Pure: fed from Canvas's assignment groups API.
 */

export type WhatIfAssignment = {
	id: number;
	pointsPossible: number;
	/** Real score, or null while ungraded (or unposted). */
	score: number | null;
	excused?: boolean;
	/** Canvas's "do not count toward the final grade". */
	omit?: boolean;
};

export type WhatIfGroup = {
	id: number;
	name: string;
	/** Percent weight; only used when the course weights groups. */
	weight: number;
	rules?: { drop_lowest?: number; drop_highest?: number; never_drop?: number[] };
	assignments: WhatIfAssignment[];
};

/** Hypothetical scores by assignment id, overriding real ones. */
export type Overrides = Record<number, number>;

type Scored = { possible: number; earned: number; id: number };

/**
 * Canvas's drop rules: lowest (or highest) scores by percentage leave the
 * group, except ones marked never-drop. Canvas searches for the drop set
 * that maximizes the grade; dropping by percentage gives the same answer
 * whenever point values are equal, which is the usual case.
 */
function applyDrops(items: Scored[], rules: WhatIfGroup["rules"]): Scored[] {
	const low = rules?.drop_lowest ?? 0;
	const high = rules?.drop_highest ?? 0;
	if (!low && !high) return items;
	const keep = new Set(rules?.never_drop ?? []);
	const pct = (s: Scored) => s.earned / s.possible;
	// Canvas never drops a group's last remaining score.
	let candidates = items.filter((s) => !keep.has(s.id)).sort((a, b) => pct(a) - pct(b));
	const room = () => Math.max(0, candidates.length - (items.length - candidates.length > 0 ? 0 : 1));
	const dropped = new Set<number>();
	for (const s of candidates.slice(0, Math.min(low, room()))) dropped.add(s.id);
	candidates = candidates.filter((s) => !dropped.has(s.id));
	for (const s of candidates.slice(candidates.length - Math.min(high, room()))) if (high) dropped.add(s.id);
	return items.filter((s) => !dropped.has(s.id));
}

/**
 * The course grade, in percent. `fill` decides what ungraded work counts as:
 * null leaves it out (Canvas's "current" grade); a fraction from 0 to 1
 * scores all of it at that level (0 is Canvas's "final" grade).
 */
export function courseGrade(groups: WhatIfGroup[], weighted: boolean, opts: { overrides?: Overrides; fill?: number | null } = {}): number | null {
	const { overrides = {}, fill = null } = opts;
	const perGroup = groups.map((g) => {
		const scored: Scored[] = [];
		for (const a of g.assignments) {
			if (a.excused || a.omit || !(a.pointsPossible > 0 || (a.score ?? 0) > 0)) continue;
			const s = overrides[a.id] ?? a.score ?? (fill === null ? null : fill * a.pointsPossible);
			if (s === null) continue;
			scored.push({ id: a.id, possible: a.pointsPossible, earned: s });
		}
		const kept = applyDrops(scored, g.rules);
		const possible = kept.reduce((n, s) => n + s.possible, 0);
		const earned = kept.reduce((n, s) => n + s.earned, 0);
		return { weight: g.weight, possible, earned };
	});

	if (!weighted) {
		const possible = perGroup.reduce((n, g) => n + g.possible, 0);
		return possible > 0 ? (perGroup.reduce((n, g) => n + g.earned, 0) / possible) * 100 : null;
	}
	// Weighted: groups with nothing to count drop out, and the rest are scaled
	// back up to 100%, as Canvas does.
	const counting = perGroup.filter((g) => g.possible > 0 && g.weight > 0);
	const totalWeight = counting.reduce((n, g) => n + g.weight, 0);
	if (!totalWeight) return null;
	return (counting.reduce((n, g) => n + (g.earned / g.possible) * g.weight, 0) / totalWeight) * 100;
}

/** Work still to be graded, counting toward the grade. */
export function remaining(groups: WhatIfGroup[], overrides: Overrides = {}): WhatIfAssignment[] {
	return groups.flatMap((g) => g.assignments.filter((a) => a.score === null && !(a.id in overrides) && !a.excused && !a.omit && a.pointsPossible > 0));
}

/**
 * The average needed on all remaining work to finish at `target` percent.
 * The final grade rises steadily with that average, so it is found by
 * bisection: exact enough, and no special cases for weights or drops.
 * Returns null when nothing is left to grade.
 */
export function neededAverage(groups: WhatIfGroup[], weighted: boolean, target: number, overrides: Overrides = {}): number | null {
	if (!remaining(groups, overrides).length) return null;
	const at = (x: number) => courseGrade(groups, weighted, { overrides, fill: x }) ?? 0;
	// Already safe even with zeros, or out of reach even with perfect scores
	// (and allowing for extra credit up to 150%).
	if (at(0) >= target) return 0;
	if (at(1.5) < target) return Infinity;
	let lo = 0;
	let hi = 1.5;
	for (let i = 0; i < 40; i++) {
		const mid = (lo + hi) / 2;
		if (at(mid) >= target) hi = mid;
		else lo = mid;
	}
	return hi * 100;
}
