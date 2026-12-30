// What voice tells of its own accord: threads that need the person, and those it was told to watch.
import type { SessionStatus } from "@earendil-works/pi-roam/v1/web/sessions";

/** How a watched thread was seen last: `rest` waits for it to work, `asked` for its question to be answered. */
export type Watched = "rest" | "working" | "asked";
export type News = "asks" | "done" | "failed";

/**
 * What became of a watched thread. One that asks something counts as at rest in Pi, as a finished one does, so its open
 * question decides first. `watch`: how it goes on, `undefined` once it is over.
 */
export function watchOf(
	before: Watched,
	{ mark, asks }: { readonly mark: SessionStatus; readonly asks: boolean },
): { readonly watch: Watched | undefined; readonly news?: News } {
	if (asks) return before === "asked" ? { watch: "asked" } : { watch: "asked", news: "asks" };
	if (mark === "working") return { watch: "working" };
	if (before === "rest") return { watch: "rest" };
	if (mark === "failed") return { watch: undefined, news: "failed" };
	// Answered, its agent goes on in a moment.
	return before === "asked" ? { watch: "rest" } : { watch: undefined, news: "done" };
}

const WATCHED = "rwbg.voice.watched";
const TOLD = "rwbg.voice.told";
const MOST_TOLD = 200;

/** The watched threads, kept for this tab: they outlive a reload. */
export function keptWatches(): Map<string, Watched> {
	try {
		const kept: unknown = JSON.parse(sessionStorage.getItem(WATCHED) ?? "[]");
		const rows = Array.isArray(kept) ? kept : [];
		return new Map(rows.filter((row) => Array.isArray(row) && typeof row[0] === "string"));
	} catch {
		return new Map();
	}
}

export function keepWatches(watches: ReadonlyMap<string, Watched>): void {
	try {
		sessionStorage.setItem(WATCHED, JSON.stringify([...watches]));
	} catch {
		// Refused: they hold until the next reload.
	}
}

/** Takes request `id` for this page to tell of: false where another open page of this browser did already. */
export function claim(id: string): boolean {
	try {
		const kept: unknown = JSON.parse(localStorage.getItem(TOLD) ?? "[]");
		const told: unknown[] = Array.isArray(kept) ? kept : [];
		if (told.includes(id)) return false;
		localStorage.setItem(TOLD, JSON.stringify([...told, id].slice(-MOST_TOLD)));
	} catch {
		// Nothing kept: told twice is better than never.
	}
	return true;
}
