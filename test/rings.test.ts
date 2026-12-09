import { describe, expect, test } from "bun:test";
import { ringLayout } from "../src/content/rings";

describe("progress ring layout", () => {
	test("one course gets one broad ring", () => {
		const r = ringLayout(1);
		expect(r.inner).toBe(80);
		expect(r.band).toBe(70);
		expect(r.stroke).toBe(63);
	});
	test("multiple courses share the radius and leave gaps", () => {
		const r = ringLayout(3);
		expect(r.inner).toBe(65);
		expect(r.band).toBe(85 / 3);
		expect(r.stroke).toBe(85 / 3 - 7);
	});
	test("no courses keeps an empty-state ring", () => {
		expect(ringLayout(0)).toEqual(ringLayout(1));
	});
	test("many courses still have a positive stroke", () => {
		for (let n = 1; n <= 40; n++) expect(ringLayout(n).stroke).toBeGreaterThan(0);
	});
});
