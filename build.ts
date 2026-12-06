/**
 * Builds the extension into dist/<browser>/. One source tree, two manifests:
 * Chrome wants a service worker key, Firefox wants a gecko id.
 *
 *   bun run build            chrome + firefox
 *   bun run build --watch    rebuild on change
 *   bun run build --zip      also write store-ready zips
 *   bun run build --dev      chrome only, with live reload and a settings hook for testing
 */
if (process.argv.includes("--dev") && process.argv.includes("--zip")) throw new Error("--dev builds carry test hooks and must never be zipped for release");
import { $ } from "bun";
import { cp, mkdir, rm, watch } from "node:fs/promises";
import pkg from "./package.json";

const ALL = ["chrome", "firefox"] as const;
type Browser = (typeof ALL)[number];
const DEV = process.argv.includes("--dev");
const BROWSERS: readonly Browser[] = DEV ? ["chrome"] : ALL;

const CANVAS = "https://*.instructure.com/*";

function manifest(browser: Browser) {
	return {
		manifest_version: 3,
		name: "Kieran's Canvas Improvements",
		// Chrome cuts short names off at 12 characters in some places.
		short_name: "Kieran's",
		description: "A free (forever) and simple Canvas extension: a nicer UI and themes, todos, GPA tracking, and better PDFs.",
		version: pkg.version,
		icons: { 16: "icons/16.png", 32: "icons/32.png", 48: "icons/48.png", 128: "icons/128.png" },
		action: { default_popup: "popup.html", default_icon: { 16: "icons/16.png", 32: "icons/32.png" } },
		permissions: ["storage"],
		host_permissions: [CANVAS],
		content_scripts: [
			{
				matches: [CANVAS],
				exclude_matches: ["https://canvadocs.instructure.com/*", "https://*.canvadocs.instructure.com/*", "https://www.instructure.com/*"],
				js: ["content.js"],
				run_at: "document_start",
				all_frames: true,
				// The rich content editor is an about:blank frame; theme it too.
				match_about_blank: true,
			},
			{
				// Only the hand-off from a Canvadocs preview to the browser's PDF viewer.
				matches: ["https://canvadocs.instructure.com/1/sessions/*", "https://*.canvadocs.instructure.com/1/sessions/*"],
				js: ["canvadocs.js"],
				run_at: "document_start",
				all_frames: true,
			},
		],
		// Chrome runs it as a service worker; Firefox as an event page.
		background: browser === "firefox" ? { scripts: ["background.js"] } : { service_worker: "background.js" },
		...(browser === "firefox" && {
			browser_specific_settings: {
				gecko: { id: "kierans-canvas@dunkirk.sh", strict_min_version: "142.0", data_collection_permissions: { required: ["none"] } },
			},
		}),
	};
}

async function build(browser: Browser) {
	const out = `dist/${browser}`;
	await rm(out, { recursive: true, force: true });
	await mkdir(out, { recursive: true });
	const res = await Bun.build({
		entrypoints: ["src/content/index.ts", "src/popup/popup.ts", "src/background.ts", "src/canvadocs.ts"],
		outdir: out,
		naming: "[name].[ext]",
		target: "browser",
		format: "iife",
		// Release builds are minified: less to download and parse in every Canvas tab.
		minify: !DEV,
		sourcemap: "none",
		define: { "process.env.KC_DEV": JSON.stringify(DEV ? "1" : "") },
	});
	if (!res.success) {
		for (const log of res.logs) console.error(log);
		throw new Error("build failed");
	}
	// Bun names the content entry after its file.
	await $`mv ${out}/index.js ${out}/content.js`.quiet();
	await cp("src/popup/popup.html", `${out}/popup.html`);
	await cp("src/popup/popup.css", `${out}/popup.css`);
	await cp("src/popup/fonts", `${out}/fonts`, { recursive: true });
	await cp("icons", `${out}/icons`, { recursive: true });
	await Bun.write(`${out}/manifest.json`, JSON.stringify(manifest(browser), null, "\t"));
	if (DEV) await Bun.write(`${out}/build-id.txt`, String(Date.now()));
}

async function buildAll() {
	const t = performance.now();
	await Promise.all(BROWSERS.map(build));
	console.log(`built ${BROWSERS.join(" + ")} in ${Math.round(performance.now() - t)}ms`);
}

await buildAll();

if (process.argv.includes("--zip")) {
	for (const b of BROWSERS) await $`cd dist/${b} && zip -qr ../kierans-canvas-${b}-${pkg.version}.zip .`;
	console.log("zipped into dist/");
}

if (process.argv.includes("--watch")) {
	console.log("watching src/ …");
	let timer: Timer | undefined;
	for await (const _ of watch("src", { recursive: true })) {
		clearTimeout(timer);
		timer = setTimeout(() => buildAll().catch((e) => console.error(e)), 80);
	}
}
