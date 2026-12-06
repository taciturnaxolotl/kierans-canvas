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

async function pdfUrl(fileId: number): Promise<string | null> {
	const file = await get<{ "content-type": string }>(`/api/v1/files/${fileId}`);
	if (file["content-type"] !== "application/pdf") return null;
	// A signed link to Canvas's file store. Unlike /download, it is served
	// inline, so the browser opens it in its own PDF viewer.
	const { public_url } = await get<{ public_url: string }>(`/api/v1/files/${fileId}/public_url`);
	return public_url;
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
		const session = sessionOf(frame.getAttribute("src") ?? "");
		if (!session?.attachment_id || session.submission_id || session.enable_annotations) return;
		const url = await pdfUrl(session.attachment_id).catch(() => null);
		if (!url || !frame.isConnected) return;

		const original = frame.getAttribute("src")!;
		frame.src = url;
		frame.classList.add("kc-pdf-frame");
		frame.setAttribute("data-kc-pdf", "native");

		const toggle = h("button", { type: "button", class: "kc-link-button" }, "Use Canvas viewer");
		toggle.addEventListener("click", (e) => {
			e.preventDefault();
			const native = frame.getAttribute("data-kc-pdf") === "native";
			frame.src = native ? original : url;
			frame.setAttribute("data-kc-pdf", native ? "canvas" : "native");
			toggle.textContent = native ? "Use browser viewer" : "Use Canvas viewer";
		});
		const bar = h("div", { class: "kc-pdf-bar" }, h("a", { href: url, target: "_blank", rel: "noopener" }, "Open in new tab"), toggle);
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
