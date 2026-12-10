import { cached, get } from "./canvas";

/**
 * A small burst of confetti from wherever a task was checked off. Skipped
 * when the user has Canvas's own "Disable celebrations" on, or asked their
 * system for reduced motion. One short-lived canvas, no libraries.
 */

let canvasSaysNo: Promise<boolean> | null = null;

/** Canvas's own preference: a student who turned off its confetti doesn't want ours. */
function celebrationsDisabled(): Promise<boolean> {
	canvasSaysNo ??= cached("celebrations", 10 * 60_000, () => get<string[]>("/api/v1/users/self/features/enabled"))
		.then((flags) => flags.includes("disable_celebrations"))
		.catch(() => false);
	return canvasSaysNo;
}

type Bit = { x: number; y: number; vx: number; vy: number; spin: number; angle: number; w: number; h: number; color: string; life: number };

export async function celebrate(from: Element, color?: string) {
	// Measured now: the click re-renders the list, and a detached button has no position.
	const origin = from.getBoundingClientRect();
	const ox = origin.left + origin.width / 2;
	const oy = origin.top + origin.height / 2;
	if (matchMedia("(prefers-reduced-motion: reduce)").matches || (await celebrationsDisabled())) return;

	const dpr = devicePixelRatio || 1;
	const canvas = document.createElement("canvas");
	canvas.className = "kc-confetti";
	document.body.append(canvas);
	// CSS owns the box (the viewport); the bitmap only adds density, so a
	// scrollbar or zoom can never shift what we draw.
	const box = canvas.getBoundingClientRect();
	canvas.width = box.width * dpr;
	canvas.height = box.height * dpr;
	const ctx = canvas.getContext("2d")!;
	ctx.scale(dpr, dpr);

	const palette = [color, "#f7b32b", "#e84a5f", "#2ec4b6", "#7b6cf6", "#ff8c42"].filter(Boolean) as string[];
	const bits: Bit[] = Array.from({ length: 44 }, () => {
		const angle = -Math.PI / 2 + (Math.random() - 0.5) * Math.PI * 0.9;
		const speed = 4 + Math.random() * 6;
		return {
			x: ox,
			y: oy,
			vx: Math.cos(angle) * speed,
			vy: Math.sin(angle) * speed,
			spin: (Math.random() - 0.5) * 0.4,
			angle: Math.random() * Math.PI,
			w: 5 + Math.random() * 4,
			h: 3 + Math.random() * 3,
			color: palette[Math.floor(Math.random() * palette.length)]!,
			life: 1,
		};
	});

	let last = performance.now();
	const frame = (now: number) => {
		const dt = Math.min(2, (now - last) / 16.7);
		last = now;
		ctx.clearRect(0, 0, box.width, box.height);
		let alive = 0;
		for (const b of bits) {
			b.vy += 0.28 * dt; // gravity
			b.vx *= 0.985;
			b.x += b.vx * dt;
			b.y += b.vy * dt;
			b.angle += b.spin * dt;
			b.life -= 0.011 * dt;
			if (b.life <= 0 || b.y > box.height + 20) continue;
			alive++;
			ctx.save();
			ctx.globalAlpha = Math.min(1, b.life * 1.6);
			ctx.translate(b.x, b.y);
			ctx.rotate(b.angle);
			ctx.fillStyle = b.color;
			ctx.fillRect(-b.w / 2, -b.h / 2, b.w, b.h);
			ctx.restore();
		}
		if (alive) requestAnimationFrame(frame);
		else canvas.remove();
	};
	requestAnimationFrame(frame);
}
