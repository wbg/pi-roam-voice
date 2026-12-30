// Reminders, kept in this browser: whichever page of Pi is in front when one is due says it. With none open it waits.
export type Reminder = { readonly id: string; readonly due: number; readonly text: string };

const KEPT = "rwbg.voice.reminders";
const MOST = 20;
const LONGEST_MINUTES = 7 * 24 * 60;

/** When a reminder in so many minutes, or at a time of day ("15:30", the next one), is due; `undefined`: no such time. */
export function dueOf(when: { readonly in?: number; readonly at?: string }, now: number): number | undefined {
	if (when.in !== undefined)
		return when.in > 0 && when.in <= LONGEST_MINUTES ? now + Math.round(when.in * 60_000) : undefined;
	const time = /^([01]?\d|2[0-3]):([0-5]\d)$/.exec(when.at ?? "");
	if (time === null) return undefined;
	const due = new Date(now);
	due.setHours(Number(time[1]), Number(time[2]), 0, 0);
	if (due.getTime() <= now) due.setDate(due.getDate() + 1);
	return due.getTime();
}

export function reminders(): readonly Reminder[] {
	try {
		const kept: unknown = JSON.parse(localStorage.getItem(KEPT) ?? "[]");
		return (Array.isArray(kept) ? kept : []).filter(
			(each): each is Reminder =>
				typeof each?.id === "string" && typeof each.due === "number" && typeof each.text === "string",
		);
	} catch {
		return [];
	}
}

function keep(all: readonly Reminder[]): boolean {
	try {
		localStorage.setItem(KEPT, JSON.stringify(all));
		return true;
	} catch {
		return false;
	}
}

/** Keeps one; false: there are too many, or the browser keeps nothing. */
export function remind(text: string, due: number): boolean {
	const all = reminders();
	if (all.length >= MOST) return false;
	return keep([...all, { id: crypto.randomUUID(), due, text }].sort((a, b) => a.due - b.due));
}

export function forget(id: string): void {
	keep(reminders().filter((each) => each.id !== id));
}

/** Takes out those due: whoever takes one says it. */
export function takeDue(now: number): readonly Reminder[] {
	const all = reminders();
	const due = all.filter((each) => each.due <= now);
	if (due.length > 0) keep(all.filter((each) => each.due > now));
	return due;
}
