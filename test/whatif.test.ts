import { describe, expect, test } from "bun:test";
import { courseGrade, neededAverage, remaining, type WhatIfGroup } from "../src/shared/whatif";

const a = (id: number, pointsPossible: number, score: number | null, extra: object = {}) => ({ id, pointsPossible, score, ...extra });

describe("course grade", () => {
	test("unweighted: points earned over points possible, ungraded left out", () => {
		const g: WhatIfGroup[] = [{ id: 1, name: "All", weight: 0, assignments: [a(1, 10, 9), a(2, 10, 7), a(3, 20, null)] }];
		expect(courseGrade(g, false)).toBeCloseTo(80);
		// Canvas's "final" grade counts ungraded work as zero.
		expect(courseGrade(g, false, { fill: 0 })).toBeCloseTo(40);
	});

	test("weighted groups, with empty groups dropping out and the rest rescaled", () => {
		const g: WhatIfGroup[] = [
			{ id: 1, name: "Homework", weight: 40, assignments: [a(1, 10, 10), a(2, 10, 8)] }, // 90%
			{ id: 2, name: "Exams", weight: 60, assignments: [a(3, 100, 70)] }, // 70%
			{ id: 3, name: "Project", weight: 0, assignments: [a(4, 50, null)] },
		];
		expect(courseGrade(g, true)).toBeCloseTo(0.9 * 40 + 0.7 * 60);
		const onlyHw: WhatIfGroup[] = [g[0]!, { ...g[1]!, assignments: [a(3, 100, null)] }];
		expect(courseGrade(onlyHw, true)).toBeCloseTo(90);
	});

	test("excused and omitted work does not count", () => {
		const g: WhatIfGroup[] = [{ id: 1, name: "All", weight: 0, assignments: [a(1, 10, 10), a(2, 10, 0, { excused: true }), a(3, 10, 0, { omit: true })] }];
		expect(courseGrade(g, false)).toBeCloseTo(100);
	});

	test("what-if overrides replace real and missing scores", () => {
		const g: WhatIfGroup[] = [{ id: 1, name: "All", weight: 0, assignments: [a(1, 10, 5), a(2, 10, null)] }];
		expect(courseGrade(g, false, { overrides: { 1: 10, 2: 10 } })).toBeCloseTo(100);
	});

	test("drop lowest, but never the last score or a never-drop one", () => {
		const g: WhatIfGroup[] = [{ id: 1, name: "Quizzes", weight: 0, rules: { drop_lowest: 1 }, assignments: [a(1, 10, 2), a(2, 10, 8), a(3, 10, 10)] }];
		expect(courseGrade(g, false)).toBeCloseTo(90);
		const guarded: WhatIfGroup[] = [{ ...g[0]!, rules: { drop_lowest: 1, never_drop: [1] } }];
		expect(courseGrade(guarded, false)).toBeCloseTo((2 + 10) / 20 * 100);
		const lone: WhatIfGroup[] = [{ ...g[0]!, assignments: [a(1, 10, 2)] }];
		expect(courseGrade(lone, false)).toBeCloseTo(20);
	});

	test("matches Canvas on a real weighted course", () => {
		// Shape of CS-2210: four weighted groups, two partly ungraded.
		const groups: WhatIfGroup[] = [
			{ id: 1, name: "Reading", weight: 15, assignments: [a(1, 10, 10), a(2, 10, 0), a(3, 10, null)] },
			{ id: 2, name: "Projects", weight: 40, assignments: [a(4, 100, 97), a(5, 100, null)] },
			{ id: 3, name: "Term Project", weight: 10, assignments: [a(6, 100, null)] },
			{ id: 4, name: "Exams", weight: 35, assignments: [a(7, 100, 83), a(8, 150, null)] },
		];
		const current = (0.5 * 15 + 0.97 * 40 + 0.83 * 35) / 90 * 100;
		expect(courseGrade(groups, true)).toBeCloseTo(current);
		const final = ((10 / 30) * 15 + (97 / 200) * 40 + 0 + (83 / 250) * 35) / 100 * 100;
		expect(courseGrade(groups, true, { fill: 0 })).toBeCloseTo(final);
	});
});

describe("needed average", () => {
	const g: WhatIfGroup[] = [{ id: 1, name: "All", weight: 0, assignments: [a(1, 50, 40), a(2, 50, null)] }];
	test("solves for the remaining average", () => {
		// 40 + x*50 = 0.9*100  =>  x = 100%
		expect(neededAverage(g, false, 90)!).toBeCloseTo(100, 1);
		expect(neededAverage(g, false, 70)!).toBeCloseTo(60, 1);
	});
	test("already safe, out of reach, and nothing left", () => {
		expect(neededAverage(g, false, 30)).toBe(0);
		// Past 100% means extra credit; past 150% is treated as out of reach.
		expect(neededAverage(g, false, 99.9)!).toBeCloseTo(119.8, 1);
		expect(neededAverage(g, false, 120)).toBe(Infinity);
		expect(neededAverage([{ ...g[0]!, assignments: [a(1, 50, 40)] }], false, 90)).toBeNull();
	});
	test("counts only real remaining work", () => {
		expect(remaining(g).map((x) => x.id)).toEqual([2]);
		expect(remaining(g, { 2: 50 })).toEqual([]);
	});
});
