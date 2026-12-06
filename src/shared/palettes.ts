export type Palette = {
	background: string;
	surface: string;
	elevated: string;
	text: string;
	textMuted: string;
	border: string;
	link: string;
	sidebar: string;
	sidebarText: string;
};

export const PALETTE_KEYS: { key: keyof Palette; label: string }[] = [
	{ key: "background", label: "Background" },
	{ key: "surface", label: "Surface" },
	{ key: "elevated", label: "Elevated" },
	{ key: "text", label: "Text" },
	{ key: "textMuted", label: "Muted text" },
	{ key: "border", label: "Borders" },
	{ key: "link", label: "Links & accent" },
	{ key: "sidebar", label: "Sidebar" },
	{ key: "sidebarText", label: "Sidebar text" },
];

export type ThemePreset = { id: string; name: string; dark: boolean; palette: Palette };

export const THEME_PRESETS: ThemePreset[] = [
	{
		id: "midnight",
		name: "Midnight",
		dark: true,
		palette: {
			background: "#14161b",
			surface: "#1b1e24",
			elevated: "#252932",
			text: "#e6e8ec",
			textMuted: "#9aa1ad",
			border: "#323743",
			link: "#7cb3ff",
			sidebar: "#0f1114",
			sidebarText: "#c9ced6",
		},
	},
	{
		id: "oled",
		name: "OLED",
		dark: true,
		palette: {
			background: "#000000",
			surface: "#0a0a0a",
			elevated: "#161616",
			text: "#f2f2f2",
			textMuted: "#9b9b9b",
			border: "#262626",
			link: "#6fb1ff",
			sidebar: "#000000",
			sidebarText: "#d4d4d4",
		},
	},
	{
		id: "mocha",
		name: "Catppuccin Mocha",
		dark: true,
		palette: {
			background: "#1e1e2e",
			surface: "#181825",
			elevated: "#313244",
			text: "#cdd6f4",
			textMuted: "#a6adc8",
			border: "#45475a",
			link: "#89b4fa",
			sidebar: "#11111b",
			sidebarText: "#bac2de",
		},
	},
	{
		id: "rosepine",
		name: "Rosé Pine",
		dark: true,
		palette: {
			background: "#191724",
			surface: "#1f1d2e",
			elevated: "#26233a",
			text: "#e0def4",
			textMuted: "#908caa",
			border: "#403d52",
			link: "#c4a7e7",
			sidebar: "#16141f",
			sidebarText: "#e0def4",
		},
	},
	{
		id: "nord",
		name: "Nord",
		dark: true,
		palette: {
			background: "#2e3440",
			surface: "#3b4252",
			elevated: "#434c5e",
			text: "#eceff4",
			textMuted: "#aeb6c4",
			border: "#4c566a",
			link: "#88c0d0",
			sidebar: "#242933",
			sidebarText: "#d8dee9",
		},
	},
	{
		id: "gruvbox",
		name: "Gruvbox",
		dark: true,
		palette: {
			background: "#1d2021",
			surface: "#282828",
			elevated: "#3c3836",
			text: "#ebdbb2",
			textMuted: "#a89984",
			border: "#504945",
			link: "#fabd2f",
			sidebar: "#1d2021",
			sidebarText: "#d5c4a1",
		},
	},
	{
		id: "tokyonight",
		name: "Tokyo Night",
		dark: true,
		palette: {
			background: "#1a1b26",
			surface: "#16161e",
			elevated: "#24283b",
			text: "#c0caf5",
			textMuted: "#9aa5ce",
			border: "#3b4261",
			link: "#7aa2f7",
			sidebar: "#13131a",
			sidebarText: "#a9b1d6",
		},
	},
	{
		id: "latte",
		name: "Catppuccin Latte",
		dark: false,
		palette: {
			background: "#eff1f5",
			surface: "#ffffff",
			elevated: "#e6e9ef",
			text: "#4c4f69",
			textMuted: "#6c6f85",
			border: "#ccd0da",
			link: "#1e66f5",
			sidebar: "#dce0e8",
			sidebarText: "#4c4f69",
		},
	},
	{
		id: "paper",
		name: "Paper",
		dark: false,
		palette: {
			background: "#f4efe6",
			surface: "#fbf8f2",
			elevated: "#ebe4d6",
			text: "#2b2622",
			textMuted: "#6f655b",
			border: "#d9cfbf",
			link: "#9c4221",
			sidebar: "#2b2622",
			sidebarText: "#f4efe6",
		},
	},
	{
		id: "solarized",
		name: "Solarized Light",
		dark: false,
		palette: {
			background: "#fdf6e3",
			surface: "#fffbf0",
			elevated: "#eee8d5",
			text: "#073642",
			textMuted: "#586e75",
			border: "#ddd6c1",
			link: "#268bd2",
			sidebar: "#073642",
			sidebarText: "#eee8d5",
		},
	},
];

export type CardPalette = { id: string; name: string; colors: string[] };

/** Applied through Canvas's own course color API, so they show up on mobile too. */
export const CARD_PALETTES: CardPalette[] = [
	{ id: "catppuccin", name: "Catppuccin", colors: ["#8839ef", "#d20f39", "#fe640b", "#40a02b", "#04a5e5", "#1e66f5", "#ea76cb", "#179299"] },
	{ id: "pastel", name: "Pastel", colors: ["#e8a0bf", "#b9a3e3", "#94c7e3", "#9fd8b5", "#f2d091", "#f5ab99", "#a8b8e8", "#c7d99a"] },
	{ id: "jewel", name: "Jewel", colors: ["#0f5e9c", "#8e1f4f", "#1d7a54", "#6a2c91", "#b35c00", "#14707d", "#a3243b", "#3d4f9f"] },
	{ id: "earth", name: "Earth", colors: ["#7b5e3b", "#5f7a3a", "#a0522d", "#3f6b5c", "#8a6f2e", "#6d4c5a", "#4f6d7a", "#9a7b4f"] },
	{ id: "ocean", name: "Ocean", colors: ["#03396c", "#005b96", "#0e7c86", "#2a9d8f", "#3d5a80", "#1d3557", "#457b9d", "#00838f"] },
	{ id: "sunset", name: "Sunset", colors: ["#f94144", "#f3722c", "#f8961e", "#f9844a", "#e76f51", "#d1495b", "#c9184a", "#ff6d00"] },
	{ id: "mono", name: "Mono", colors: ["#2d3b45", "#3c4b55", "#4b5a64", "#5a6973", "#2d3b45", "#3c4b55", "#4b5a64", "#5a6973"] },
];

export const FONTS = [
	"Atkinson Hyperlegible",
	"Inter",
	"DM Sans",
	"Figtree",
	"Lexend",
	"Manrope",
	"Nunito",
	"Outfit",
	"Plus Jakarta Sans",
	"Poppins",
	"Rubik",
	"Space Grotesk",
	"Work Sans",
	"IBM Plex Sans",
	"Source Serif 4",
	"Literata",
	"Lora",
	"Fraunces",
	"JetBrains Mono",
	"Comic Neue",
];
