import type { ThemeMode } from "./settings";

export function themeActive(mode: ThemeMode, opts: { systemDark: boolean }): boolean {
	return mode === "on" || (mode === "system" && opts.systemDark);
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

/** The timestamp of `d`'s local midnight: the boundary the day groupings share. */
export function startOfDay(d: Date): number {
	return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
}

/** A due date inside this window counts as urgent: overdue, or due within 3 hours. */
export const DUE_SOON_MS = 3 * 36e5;

/** Section a due date falls in, by distance: "Overdue", "Due today", "Due in 4 days". */
export function dueGroup(date: Date, now: Date): string {
	const days = Math.round((startOfDay(date) - startOfDay(now)) / 864e5);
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
