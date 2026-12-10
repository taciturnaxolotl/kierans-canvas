import { describe, expect, test } from "bun:test";
import { ringGeometry } from "../src/content/rings";

describe("progress ring geometry", () => {
	// The one regression that matters: every ring, at any course count, must
	// fit between the center hole and the viewBox edge without touching.
	test("rings fit inside the 300px viewBox", () => {
		for (let n = 1; n <= 40; n++) {
			const { radii, stroke } = ringGeometry(n);
			expect(stroke).toBeGreaterThan(0);
			// Index 0 is the outermost ring.
			expect(radii[0]! + stroke / 2).toBeLessThanOrEqual(150);
			// The innermost must clear the hole: 80px alone, 65px shared.
			const hole = n === 1 ? 80 : 65;
			const innermost = radii[n - 1]!;
			expect(innermost - stroke / 2).toBeGreaterThanOrEqual(hole);
			// Radii step down with even spacing, never overlap the next ring.
			for (let i = 1; i < n; i++) expect(radii[i - 1]! - radii[i]!).toBeGreaterThanOrEqual(stroke);
		}
	});
	test("a single course gets a thicker ring than any shared layout", () => {
		const solo = ringGeometry(1);
		for (let n = 2; n <= 12; n++) expect(solo.stroke).toBeGreaterThan(ringGeometry(n).stroke);
	});
});
