import { THEME_PRESETS, type Palette } from "./palettes";

export type ThemeMode = "off" | "on" | "system";

export type GradeStep = { letter: string; min: number; points: number };

/** The common US 4.0 scale with plus/minus. Edited at the bottom of Canvas's Grades page. */
export const DEFAULT_GPA_SCALE: GradeStep[] = [
	{ letter: "A", min: 93, points: 4.0 },
	{ letter: "A-", min: 90, points: 3.7 },
	{ letter: "B+", min: 87, points: 3.3 },
	{ letter: "B", min: 83, points: 3.0 },
	{ letter: "B-", min: 80, points: 2.7 },
	{ letter: "C+", min: 77, points: 2.3 },
	{ letter: "C", min: 73, points: 2.0 },
	{ letter: "C-", min: 70, points: 1.7 },
	{ letter: "D+", min: 67, points: 1.3 },
	{ letter: "D", min: 63, points: 1.0 },
	{ letter: "D-", min: 60, points: 0.7 },
	{ letter: "F", min: 0, points: 0 },
];

export const DEFAULTS = {
	// appearance
	themeMode: "off" as ThemeMode,
	themePreset: "clean",
	palette: THEME_PRESETS[0]!.palette as Palette,
	font: "",
	removeLogo: false,
	niceIcons: true,
	niceCards: true,

	// dashboard
	fullWidth: false,
	condensedCards: false,
	gradientCards: false,
	hideFeedback: false,
	cardGrades: true,
	cardGradesHover: true,
	cardTasks: true,
	cardTasksMax: 3,
	cardTasksPastDue: true,
	hideCompleted: true,

	// to do sidebar + dates
	betterTodo: true,
	confetti: true,
	/** How many days back overdue work stays listed; 0 shows all still-owed work. */
	overdueDays: 14,
	todoRange: 14,
	todoRings: false,
	relativeDates: false,
	use24h: false,

	// grades
	gpa: true,
	gpaScale: DEFAULT_GPA_SCALE,
	/** Credit hours the user typed, by course id. Beats the syllabus. */
	gpaCredits: {} as Record<string, number>,
	/** Letter grades the user typed (say, from their transcript), by course id. */
	gpaLetters: {} as Record<string, string>,
	/**
	 * For courses where Canvas shows no grade: the assignment id holding the
	 * course grade, or "none" to ignore the automatic guess.
	 */
	gpaSources: {} as Record<string, string>,
	/** Goals and what-ifs on each course's Grades page. */
	whatIf: true,
	/** The letter each course is aimed at, by course id. */
	gradeGoals: {} as Record<string, string>,
	gpaPriorGpa: 0,
	gpaPriorCredits: 0,

	// files
	nativePdf: true,
	darkPdf: false,

};

export type Settings = typeof DEFAULTS;
export type SettingKey = keyof Settings;

const ext = globalThis.chrome;

/** Before scheduling was removed, its users still had a theme picked. Keep it on for them. */
export function normalizeSettings(s: Settings): Settings {
	return (s.themeMode as string) === "schedule" ? { ...s, themeMode: "on" } : s;
}

export async function loadSettings(): Promise<Settings> {
	const stored = (await ext.storage.sync.get(null)) as Partial<Settings>;
	return normalizeSettings({ ...DEFAULTS, ...stored });
}

export function saveSettings(patch: Partial<Settings>): Promise<void> {
	return ext.storage.sync.set(patch);
}

export function onSettingsChanged(fn: (patch: Partial<Settings>) => void): void {
	ext.storage.onChanged.addListener((changes, area) => {
		if (area !== "sync") return;
		const patch: Record<string, unknown> = {};
		for (const [k, v] of Object.entries(changes)) patch[k] = v.newValue ?? DEFAULTS[k as SettingKey];
		fn(patch as Partial<Settings>);
	});
}
