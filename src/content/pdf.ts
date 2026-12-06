import { get } from "./canvas";
import { h, onMutate, type Feature } from "./dom";

type DocSession = { attachment_id?: number; submission_id?: number | null; enable_annotations?: boolean | null };

/** Canvadocs iframes point at `/api/v1/canvadoc_session?blob=<jwt>`; the JWT says which file. */
function sessionOf(src: string): DocSession | null {
	try {
		const blob = new URL(src, location.href).searchParams.get("blob");
		const payload = blob?.split(".")[1];
		if (!payload) return null;
		return JSON.parse(atob(payload.replace(/-/g, "+").replace(/_/g, "/"))) as DocSession;
	} catch {
		return null;
	}
}

/**
 * Where the browser's viewer reads a file from; returns a taker for fresh
 * links, null while none is ready. A real PDF comes straight from Canvas's
 * file store under its own name, and those links work once each, so a spare
 * is kept on hand. Anything else (slides, documents, sheets) is the PDF
 * Canvadocs already converted it to, reached through Canvas's own preview
 * link (see canvadocs.ts), which is good for any number of loads.
 */
async function nativeSource(fileId: number, preview: string, onSpare: (url: string) => void): Promise<() => string | null> {
	const file = await get<{ "content-type": string }>(`/api/v1/files/${fileId}`);
	if (file["content-type"] !== "application/pdf") {
		const url = `${preview}#kc-native`;
		onSpare(url);
		return () => url;
	}
	const publicUrl = async () => (await get<{ public_url: string }>(`/api/v1/files/${fileId}/public_url`)).public_url;
	let spare: string | null = await publicUrl();
	onSpare(spare);
	return () => {
		const used = spare;
		spare = null;
		if (used)
			publicUrl()
				.then((next) => onSpare((spare = next)))
				.catch(() => {});
		return used;
	};
}

/**
 * Swaps Canvas's Canvadocs previews for the browser's built-in PDF viewer:
 * real text selection, search, zoom, and printing. Submission previews keep
 * Canvadocs, since that is where teacher annotations live.
 */
export function nativePdf(): Feature {
	const swapped = new Map<HTMLIFrameElement, { src: string; bar: HTMLElement }>();

	const swap = async (frame: HTMLIFrameElement) => {
		frame.setAttribute("data-kc-pdf", "pending");
		const original = frame.getAttribute("src") ?? "";
		const session = sessionOf(original);
		if (!session?.attachment_id || session.submission_id || session.enable_annotations) return;
		const link = h("a", { target: "_blank", rel: "noopener" }, "Open in new tab");
		const take = await nativeSource(session.attachment_id, original, (url) => (link.href = url)).catch(() => null);
		const first = take?.();
		if (!take || !first || !frame.isConnected) return;

		frame.src = first;
		frame.classList.add("kc-pdf-frame");
		frame.setAttribute("data-kc-pdf", "native");

		const toggle = h("button", { type: "button", class: "kc-link-button" }, "Use Canvas viewer");
		toggle.addEventListener("click", (e) => {
			e.preventDefault();
			const native = frame.getAttribute("data-kc-pdf") === "native";
			const next = native ? original : take();
			if (!next) return;
			frame.src = next;
			frame.setAttribute("data-kc-pdf", native ? "canvas" : "native");
			toggle.textContent = native ? "Use browser viewer" : "Use Canvas viewer";
		});
		// The link's href is the spare; following it spends it.
		link.addEventListener("click", (e) => {
			if (!take()) e.preventDefault();
		});
		const bar = h("div", { class: "kc-pdf-bar" }, link, toggle);
		const anchor = frame.closest("#doc_preview") ?? frame;
		anchor.before(bar);
		swapped.set(frame, { src: original, bar });
	};

	const stop = onMutate(() => {
		for (const f of document.querySelectorAll<HTMLIFrameElement>("iframe[src*='canvadoc_session']:not([data-kc-pdf])")) void swap(f);
	}, "pdf");

	return {
		stop() {
			stop();
			for (const [frame, { src, bar }] of swapped) {
				frame.src = src;
				frame.classList.remove("kc-pdf-frame");
				frame.removeAttribute("data-kc-pdf");
				bar.remove();
			}
			swapped.clear();
			document.querySelectorAll("iframe[data-kc-pdf]").forEach((f) => f.removeAttribute("data-kc-pdf"));
		},
	};
}
