// Lucide icons (ISC), inlined at build time. Only the ones we use ship.
import bookOpen from "lucide-static/icons/book-open.svg" with { type: "text" };
import calendar from "lucide-static/icons/calendar.svg" with { type: "text" };
import chartColumn from "lucide-static/icons/chart-column.svg" with { type: "text" };
import check from "lucide-static/icons/check.svg" with { type: "text" };
import circleHelp from "lucide-static/icons/circle-help.svg" with { type: "text" };
import clipboardCheck from "lucide-static/icons/clipboard-check.svg" with { type: "text" };
import ellipsis from "lucide-static/icons/ellipsis-vertical.svg" with { type: "text" };
import fileText from "lucide-static/icons/file-text.svg" with { type: "text" };
import folder from "lucide-static/icons/folder.svg" with { type: "text" };
import gauge from "lucide-static/icons/gauge.svg" with { type: "text" };
import history from "lucide-static/icons/history.svg" with { type: "text" };
import inbox from "lucide-static/icons/inbox.svg" with { type: "text" };
import megaphone from "lucide-static/icons/megaphone.svg" with { type: "text" };
import messages from "lucide-static/icons/messages-square.svg" with { type: "text" };
import notebookPen from "lucide-static/icons/notebook-pen.svg" with { type: "text" };
import pencil from "lucide-static/icons/pencil.svg" with { type: "text" };
import users from "lucide-static/icons/users.svg" with { type: "text" };
import video from "lucide-static/icons/video.svg" with { type: "text" };

const SOURCES = {
	"book-open": bookOpen,
	calendar,
	"chart-column": chartColumn,
	check,
	"circle-help": circleHelp,
	"clipboard-check": clipboardCheck,
	ellipsis,
	"file-text": fileText,
	folder,
	gauge,
	history,
	inbox,
	megaphone,
	messages,
	"notebook-pen": notebookPen,
	pencil,
	users,
	video,
};

export type IconName = keyof typeof SOURCES;

const parsed = new Map<IconName, SVGSVGElement>();

/** A fresh Lucide icon element, sized by font-size and colored by currentColor. */
export function icon(name: IconName, cls = "kc-icon"): SVGSVGElement {
	let tpl = parsed.get(name);
	if (!tpl) {
		tpl = new DOMParser().parseFromString(SOURCES[name], "image/svg+xml").documentElement as unknown as SVGSVGElement;
		tpl.removeAttribute("width");
		tpl.removeAttribute("height");
		tpl.setAttribute("aria-hidden", "true");
		tpl.setAttribute("focusable", "false");
		parsed.set(name, tpl);
	}
	const el = document.importNode(tpl, true);
	el.setAttribute("class", cls);
	return el;
}
