import type { ThemeMode } from "./settings";

function minutes(hhmm: string): number {
	const [h, m] = hhmm.split(":").map(Number);
	return (h ?? 0) * 60 + (m ?? 0);
}

/** Whether a "HH:MM" window contains `now`. Windows may wrap past midnight. */
export function inWindow(start: string, end: string, now: Date): boolean {
	const s = minutes(start);
	const e = minutes(end);
	const n = now.getHours() * 60 + now.getMinutes();
	if (s === e) return true;
	return s < e ? n >= s && n < e : n >= s || n < e;
}

export function themeActive(mode: ThemeMode, opts: { now: Date; systemDark: boolean; start: string; end: string }): boolean {
	switch (mode) {
		case "on":
			return true;
		case "system":
			return opts.systemDark;
		case "schedule":
			return inWindow(opts.start, opts.end, opts.now);
		default:
			return false;
	}
}

const rtf = new Intl.RelativeTimeFormat(undefined, { numeric: "auto" });

export function relative(date: Date, now: Date): string {
	const diff = date.getTime() - now.getTime();
	const abs = Math.abs(diff);
	const min = 60_000;
	const hour = 60 * min;
	const day = 24 * hour;
	if (abs < hour) return rtf.format(Math.round(diff / min), "minute");
	if (abs < day) return rtf.format(Math.round(diff / hour), "hour");
	if (abs < 7 * day) return rtf.format(Math.round(diff / day), "day");
	return rtf.format(Math.round(diff / (7 * day)), "week");
}

/** Sidebar-sized: "Dec 9 at 1:00 PM", or relative when preferred. */
export function formatDueLong(date: Date, now: Date, opts: { relative: boolean; use24h: boolean }): string {
	if (opts.relative) return relative(date, now);
	const day = date.toLocaleDateString(undefined, { month: "short", day: "numeric" });
	const time = date.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit", hour12: !opts.use24h });
	return `${day} at ${time}`;
}

/** Section a due date falls in, by distance: "Overdue", "Due today", "Due in 4 days". */
export function dueGroup(date: Date, now: Date): string {
	const startOf = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
	const days = Math.round((startOf(date) - startOf(now)) / 864e5);
	if (date < now) return "Overdue";
	if (days === 0) return "Due today";
	if (days === 1) return "Due tomorrow";
	return `Due in ${days} days`;
}

/** Short, card-sized: a time for today, otherwise a date like "Dec 9". */
export function formatDue(date: Date, now: Date, opts: { relative: boolean; use24h: boolean }): string {
	if (opts.relative) return relative(date, now);
	if (date.toDateString() === now.toDateString()) {
		return date.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit", hour12: !opts.use24h });
	}
	return date.toLocaleDateString(undefined, { month: "short", day: "numeric" });
}

/**
 * Whether work due at `due` is recent enough to list, given a limit in days
 * on how old overdue work may be (0: no limit). Upcoming work always is.
 */
export function withinOverdue(due: Date, days: number, now = Date.now()): boolean {
	const t = due.getTime();
	return t >= now || days === 0 || now - t <= days * 864e5;
}
