import { describe, expect, test } from "bun:test";
import { chroma, liftForDark, luminance, parseColor, parseHex, readableOn, toHex } from "../src/shared/color";
import { computeGpa, defaultCredits, gradeFor, gradeLikeAssignment, parseCredits, parseCutoffs, stepFor, termHistory } from "../src/shared/gpa";
import { DEFAULT_GPA_SCALE } from "../src/shared/settings";
import { dueGroup, formatDue, inWindow, relative, themeActive, withinOverdue } from "../src/shared/time";

describe("color", () => {
	test("parses computed style strings", () => {
		expect(parseColor("rgb(255, 255, 255)")).toEqual({ r: 255, g: 255, b: 255, a: 1 });
		expect(parseColor("rgba(0, 0, 0, 0)")).toEqual({ r: 0, g: 0, b: 0, a: 0 });
		expect(parseColor("rgb(10 20 30 / 50%)")).toEqual({ r: 10, g: 20, b: 30, a: 0.5 });
		expect(parseColor("transparent")).toBeNull();
	});
	test("parses hex", () => {
		expect(parseHex("#fff")).toEqual({ r: 255, g: 255, b: 255, a: 1 });
		expect(toHex(parseHex("#2d3b45")!)).toBe("#2d3b45");
		expect(parseHex("#00000080")!.a).toBeCloseTo(0.5, 1);
	});
	test("luminance and chroma separate canvas grays from content colors", () => {
		expect(luminance(parseHex("#ffffff")!)).toBeCloseTo(1);
		expect(luminance(parseHex("#2d3b45")!)).toBeLessThan(0.05);
		expect(chroma(parseHex("#f5f5f5")!)).toBe(0);
		expect(chroma(parseHex("#0374b5")!)).toBeGreaterThan(0.5);
	});
	test("readable text color picks the higher contrast", () => {
		expect(readableOn("#ffffff")).toBe("#000000");
		expect(readableOn("#1e1e2e")).toBe("#ffffff");
		// Mid-tone accents read better with black, though they "feel" dark.
		expect(readableOn("#83a598")).toBe("#000000");
		expect(readableOn("#7aa2f7")).toBe("#000000");
		expect(readableOn("#2f5bc4")).toBe("#ffffff");
	});
	test("lifting colors for dark backgrounds keeps their hue", () => {
		const red = parseHex("#c71f23")!;
		const lifted = liftForDark(red);
		expect(luminance(lifted)).toBeGreaterThanOrEqual(0.3);
		expect(lifted.r).toBeGreaterThan(lifted.g);
		expect(liftForDark(parseHex("#7cb3ff")!)).toEqual(parseHex("#7cb3ff")!);
	});
});

describe("time", () => {
	const at = (h: number, m = 0) => new Date(2026, 0, 1, h, m);
	test("schedule windows wrap midnight", () => {
		expect(inWindow("20:00", "07:00", at(23))).toBe(true);
		expect(inWindow("20:00", "07:00", at(3))).toBe(true);
		expect(inWindow("20:00", "07:00", at(12))).toBe(false);
		expect(inWindow("09:00", "17:00", at(12))).toBe(true);
		expect(inWindow("09:00", "17:00", at(17))).toBe(false);
	});
	test("theme modes", () => {
		const base = { now: at(12), systemDark: true, start: "20:00", end: "07:00" };
		expect(themeActive("off", base)).toBe(false);
		expect(themeActive("on", base)).toBe(true);
		expect(themeActive("system", base)).toBe(true);
		expect(themeActive("schedule", base)).toBe(false);
	});
	test("due groups", () => {
		const now = new Date(2026, 11, 5, 12); // a Saturday
		expect(dueGroup(new Date(2026, 11, 5, 9), now)).toBe("Overdue");
		expect(dueGroup(new Date(2026, 11, 5, 23), now)).toBe("Due today");
		expect(dueGroup(new Date(2026, 11, 6, 1), now)).toBe("Due tomorrow");
		expect(dueGroup(new Date(2026, 11, 9, 13), now)).toBe("Due in 4 days");
		expect(dueGroup(new Date(2026, 11, 20), now)).toBe("Due in 15 days");
	});
	test("overdue limit", () => {
		const now = new Date(2026, 11, 5, 12).getTime();
		const ago = (d: number) => new Date(now - d * 864e5);
		expect(withinOverdue(ago(-3), 7, now)).toBe(true); // upcoming
		expect(withinOverdue(ago(5), 7, now)).toBe(true);
		expect(withinOverdue(ago(8), 7, now)).toBe(false);
		expect(withinOverdue(ago(400), 0, now)).toBe(true); // no limit
	});
	test("relative dates", () => {
		const now = at(12);
		expect(relative(at(14), now)).toBe("in 2 hours");
		expect(relative(new Date(2026, 0, 3, 12), now)).toBe("in 2 days");
		expect(relative(at(11, 30), now)).toBe("30 minutes ago");
		expect(formatDue(at(14), now, { relative: false, use24h: true })).toContain("14:00");
		expect(formatDue(new Date(2026, 0, 9, 13), now, { relative: false, use24h: false })).toBe("Jan 9");
	});
});

describe("gpa", () => {
	const scale = DEFAULT_GPA_SCALE;
	test("steps by score", () => {
		expect(stepFor(93, scale)!.letter).toBe("A");
		expect(stepFor(92.99, scale)!.letter).toBe("A-");
		expect(stepFor(12, scale)!.letter).toBe("F");
	});
	test("course letter wins over score", () => {
		expect(gradeFor({ score: 95, letter: "B+", credits: 3 }, scale)!.points).toBe(3.3);
		expect(gradeFor({ score: 95, letter: "Pass", credits: 3 }, scale)!.letter).toBe("A");
		expect(gradeFor({ score: null, letter: null, credits: 3 }, scale)).toBeUndefined();
	});
	test("weighted gpa skips ungraded and zero credit courses", () => {
		const r = computeGpa(
			[
				{ score: 95, letter: null, credits: 3 },
				{ score: 85, letter: null, credits: 4 },
				{ score: null, letter: null, credits: 3 },
				{ score: 100, letter: null, credits: 0 },
			],
			scale,
		);
		expect(r.credits).toBe(7);
		expect(r.gpa).toBeCloseTo((4 * 3 + 3 * 4) / 7);
	});
	test("cumulative folds in prior work", () => {
		const r = computeGpa([{ score: 95, letter: null, credits: 3 }], scale, { gpa: 3.0, credits: 30 });
		expect(r.cumulative).toBeCloseTo((12 + 90) / 33);
		expect(r.cumulativeCredits).toBe(33);
	});
	test("term history runs cumulative forward from prior work", () => {
		const h = termHistory(
			[
				{ name: "Fall", courses: [{ score: 95, letter: null, credits: 3 }] },
				{ name: "Spring", courses: [{ score: 85, letter: null, credits: 3 }, { score: null, letter: null, credits: 4 }] },
				{ name: "Empty", courses: [] },
			],
			scale,
			{ gpa: 2.0, credits: 6 },
		);
		expect(h.map((t) => t.gpa)).toEqual([4, 3, null]);
		expect(h[0]!.cumulative).toBeCloseTo((12 + 12) / 9);
		expect(h[1]!.cumulative).toBeCloseTo((12 + 12 + 9) / 12);
		expect(h[2]!.cumulative).toBeCloseTo(h[1]!.cumulative!);
	});
	test("credits from syllabi", () => {
		// Real sentences from syllabi in the wild.
		expect(parseCredits("Course Information Credits 3.0 credits will be earned upon successful completion")).toBe(3);
		expect(parseCredits("Credits 5.0 credits will be earned")).toBe(5);
		expect(parseCredits("Credits 0.0 credits will be earned")).toBe(0);
		expect(parseCredits("Catalog Description (3 credits) Introduction to digital logic")).toBe(3);
		expect(parseCredits("Credits 4.0 credits will be earned. If you are taking this class for 2 credits, ...")).toBe(4);
		expect(parseCredits("Extra Credit Policy: 10 points. Credit hours: 4")).toBe(4);
		expect(parseCredits("3 semester credit hours")).toBe(3);
		expect(parseCredits("Course: CHEM 101, 4 units. Prerequisite: none")).toBe(4);
		expect(parseCredits("Units: 5")).toBe(5);
		expect(parseCredits("This is a 3 semester hour course.")).toBe(3);
		expect(parseCredits("Credit Hours: 3 (3-0)")).toBe(3);
		expect(parseCredits("3 cr. hrs.")).toBe(3);
		expect(parseCredits("ECTS credits: 6")).toBe(6);
		expect(parseCredits("No late credit for reading. Extra credit at my discretion.")).toBeNull();
		expect(parseCredits("Worth 100 points")).toBeNull();
	});
	test("grade posted as an assignment", () => {
		const pick = (...names: string[]) => gradeLikeAssignment(names.map((name) => ({ name })))?.name;
		// Instructors abbreviate however they like; the shape is "<word> grade" or "<word> points".
		expect(pick("Final Exam", "Attendance", "Tol Points", "Psnt Grade")).toBe("Psnt Grade");
		expect(pick("Final Exam", "Tol Points")).toBe("Tol Points");
		expect(pick("Current Grade")).toBe("Current Grade");
		expect(pick("Overall Course Grade (%)")).toBe("Overall Course Grade (%)");
		expect(pick("Total Points", "Midterm Grade")).toBe("Midterm Grade");
		expect(pick("Grade to Date")).toBe("Grade to Date");
		expect(pick("Running Total")).toBe("Running Total");
		expect(pick("Final Exam", "Grade Reflection Essay", "Lab Grades Rubric", "Peer Review: Grade Your Partner", "Points of View Essay")).toBeUndefined();
	});
	test("course cutoffs decide the letter, the scale decides the points", () => {
		const math = [
			{ letter: "A", min: 92 },
			{ letter: "A-", min: 90 },
			{ letter: "B+", min: 88 },
			{ letter: "B", min: 82 },
			{ letter: "F", min: 0 },
		];
		expect(gradeFor({ score: 92.5, letter: null, credits: 4, cutoffs: math }, scale)!.points).toBe(4);
		expect(gradeFor({ score: 92.5, letter: null, credits: 4 }, scale)!.letter).toBe("A-");
		expect(gradeFor({ score: 82.5, letter: null, credits: 4, cutoffs: math }, scale)!.letter).toBe("B");
		// A course that gives A+ still counts on a scale that stops at A.
		const plus = [{ letter: "A+", min: 97 }, ...math];
		expect(gradeFor({ score: 98, letter: null, credits: 3, cutoffs: plus }, scale)!.points).toBe(4);
		expect(gradeFor({ score: 98, letter: "A+", credits: 3 }, scale)!.points).toBe(4);
	});
	test("grading scales from real syllabi", () => {
		const letters = (t: string) => parseCutoffs(t)?.map((c) => `${c.letter}${c.min}`).join(" ");
		// CS-2210, PHYS-2110, and friends: bare cutoffs.
		expect(letters("rse averages. Grading Scale Course Average Course Grade 93 A 90 A- 87 B+ 83 B 80 B- 77 C+ 73 C 70 C- 67 D+ 63 D 60 D- <60 F Course Schedule week 1")).toBe(
			"A93 A-90 B+87 B83 B-80 C+77 C73 C-70 D+67 D63 D-60 F0",
		);
		expect(letters("Grading Scale Course Average Course Grade 93.0 A 90.0 A- 87 B+ 83 B 80 B- 77 C+ 73 C 70 C- 67 D+ 63 D 60 D- <60 F Note: 1. A passing grade (60%)")).toBe(
			"A93 A-90 B+87 B83 B-80 C+77 C73 C-70 D+67 D63 D-60 F0",
		);
		// MATH-1705: ranges, number first.
		expect(letters("Grading Scale Course Average Course Grade 92-100 A 90-91.5 A- 88-89.5 B+ 82-87.5 B 80-81.5 B- 78-79.5 C+ 72-77.5 C 70-71.5 C- 68-69.5 D+ 62-67.5 D 60-61.5 D- <60 F Return")).toBe(
			"A92 A-90 B+88 B82 B-80 C+78 C72 C-70 D+68 D62 D-60 F0",
		);
		// EGCP-1010: letter first.
		expect(letters("Total 100% Grade Scale Letter Grade Percentage Range A 94-100% A- 90-94% B+ 87-90% B 84-87% B- 80-84% C+ 77-80% C 74-77% C- 70-74% D+ 67-70% D 64-67% D- 60-64% F Below 60% Course Policies")).toBe(
			"A94 A-90 B+87 B84 B-80 C+77 C74 C-70 D+67 D64 D-60 F0",
		);
		// COM-1100: en dashes and "59 & below".
		expect(letters("Grading Scale Course Average Course Grade 93-100 A 90 -92.99 A- 87 – 89.99 B+ 83 – 86.99 B 80 – 82.99 B- 77– 79.99 C+ 73 – 76.99 C 70 – 72.99 C- 67 – 69.99 D+ 63 – 66.99 D 60 -62.99 D- 59 & below F Grading")).toBe(
			"A93 A-90 B+87 B83 B-80 C+77 C73 C-70 D+67 D63 D-60 F0",
		);
		// PHYS-2110: a weights table comes first under the same heading.
		expect(letters("Grading Scale The table below shows what consist of your course grade. Graded Item Value Homework 15% Exams 50% of Course Average for each letter grade. Grading Scale Course Average Course Grade 93.0 A 90.0 A- 87 B+ 83 B 80 B- 77 C+ 73 C 70 C- 67 D+ 63 D 60 D- <60 F Note")).toBe(
			"A93 A-90 B+87 B83 B-80 C+77 C73 C-70 D+67 D63 D-60 F0",
		);
		// Formats from other schools' syllabi.
		expect(letters("Grading: A = 93-100, B = 85-92, C = 77-84, D = 70-76, F = below 70")).toBe("A93 B85 C77 D70 F0");
		expect(letters("Letter Grades A: 90% and above B: 80% and above C: 70% and above D: 60% and above F: below 60%")).toBe("A90 B80 C70 D60 F0");
		expect(letters("Grade Distribution 90%+ A 80%+ B 70%+ C 60%+ D Below 60% F")).toBe("A90 B80 C70 D60 F0");
		expect(letters("Letter | Points | Percent A 4.0 94-100 A- 3.7 90-93 B+ 3.3 87-89 B 3.0 84-86 B- 2.7 80-83 F 0.0 0-59")).toBe("A94 A-90 B+87 B84 B-80 F0");
		expect(letters("Final grades will be assigned as follows: A+ 97 A 93 A- 90 B+ 87 B 83 B- 80 C 70 F <70")).toBe("A+97 A93 A-90 B+87 B83 B-80 C70 F0");
		// Prose and weight tables must not read as a scale.
		expect(parseCutoffs("To earn an A you need about 90 points; most students land a B around 80, a C near 70 and a D by 60.")).toBeNull();
		expect(parseCutoffs("Weights: Homework 20% Quizzes 15% Labs 25% Midterm 20% Final 20%. Office hours are in room A 101.")).toBeNull();
		expect(parseCutoffs("Assignments A1 25%, A2 25%, A3 25%, A4 25%")).toBeNull();
		expect(parseCutoffs("You will get an A if you work hard. Grading scale: see the course page.")).toBeNull();
		expect(parseCutoffs("Grade A 93 percent")).toBeNull();
	});
	test("credit heuristic", () => {
		expect(defaultCredits("CS-2210-01")).toBe(3);
		expect(defaultCredits("EGCP 1010")).toBe(3);
		expect(defaultCredits("Career Services Orientation 24-25")).toBe(0);
		expect(defaultCredits("Gen Ed Fall 26")).toBe(0);
	});
});
