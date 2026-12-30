// What a person said, as what to do at once. A sentence is such an order only where all of it is one; anything else goes
// to the operator (`operator.ts`), which understands more and takes a second or two.

export type Named = { readonly id: string; readonly name: string };

export type Said = {
	readonly threads: readonly Named[];
	readonly projects: readonly Named[];
	/** What Ctrl+K offers now, by its title. */
	readonly commands: readonly Named[];
	/** The answers of the request shown for a yes, where one is shown (`[]`: yes or no). */
	readonly asked: readonly string[] | undefined;
	/** How many web results are at hand to open. */
	readonly results?: number;
	/** Everything said is written down, until told otherwise. */
	readonly dictating?: boolean;
};

export type Intent =
	| { readonly kind: "slot" | "result"; readonly number: number }
	| { readonly kind: "thread" | "project" | "command"; readonly id: string; readonly name: string }
	| { readonly kind: "new"; readonly project: Named | undefined }
	| { readonly kind: "write"; readonly text: string; readonly send: boolean }
	/** No order known here: for the operator to understand. */
	| { readonly kind: "ask"; readonly text: string }
	| { readonly kind: "choose"; readonly at: number }
	| { readonly kind: "scroll"; readonly to: "up" | "down" | "top" | "bottom" }
	| {
			readonly kind:
				| "needs"
				| "review"
				| "confirm"
				| "decline"
				| "close"
				| "send"
				| "scratch"
				| "stop"
				| "back"
				| "stay"
				| "sleep"
				| "dictate"
				| "talk"
				| "mute"
				| "listen"
				| "announce"
				| "announce-not"
				| "help"
				| "unclear"
				| "nothing";
	  };

const NUMBERS = ["zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine"];
const PLACES = ["first", "second", "third", "fourth", "fifth"];
/** How a number is heard where one is expected. */
const HEARD: Readonly<Record<string, string>> = { to: "2", too: "2", for: "4", won: "1", free: "3", ate: "8" };

const ORDERS: readonly (readonly [RegExp, Order])[] = [
	[/^((what|who|which one|which thread) needs me( now)?|(show |open |go to )?(the )?next( one| request)?)$/, "needs"],
	[/^(approve|review|answer)( it| that| this)?( command| request| question)?$/, "review"],
	[/^what (is it|does it|do you) (asking|ask|want|need)( me)?$/, "review"],
	[/^send( it| that| this| message| the message)?( now)?$/, "send"],
	[/^(scratch|undo|delete) that$/, "scratch"],
	[/^stop( it| now| working| the agent)?$/, "stop"],
	[/^go back$/, "back"],
	[/^(keep listening|stay on|hands ?free)$/, "stay"],
	[/^(stop listening|go to sleep|mic(rophone)? off|that s all)$/, "sleep"],
	[/^(start )?(dictating|dictation( mode)?( on)?)$/, "dictate"],
	[/^(talk (back )?to me|talk back|speak (up|to me)|unmute( yourself)?)$/, "talk"],
	[/^(be quiet|stop talking|do not talk|don t talk|mute( yourself)?)$/, "mute"],
	[
		/^((tell|warn|call) me|let me know) (when|whenever|if|as soon as) (anything|something|any thread|a thread|anyone|someone) needs me$|^announcements? on$/,
		"announce",
	],
	[
		/^(stop announcing|no (more )?announcements?|announcements? off|stop telling me( (when|if) (anything|something) needs me)?)$/,
		"announce-not",
	],
	[/^(voice )?help$|^what can i say$/, "help"],
];
type Order =
	| "needs"
	| "review"
	| "send"
	| "scratch"
	| "stop"
	| "back"
	| "stay"
	| "sleep"
	| "dictate"
	| "talk"
	| "mute"
	| "announce"
	| "announce-not"
	| "help";

export function interpret(heard: string, said: Said): Intent {
	const text = heard.trim();
	const plain = plainOf(text)
		.replace(/^(hey |ok |okay )?(pi |please )?(?=.)/, "")
		.replace(/ please$/, "");
	if (plain === "") return { kind: "nothing" };
	if (said.asked !== undefined) return answered(plain, said.asked);
	if (said.dictating === true) {
		if (/^(stop|end) (dictating|dictation)$/.test(plain)) return { kind: "listen" };
		if (/^(send( it)?|scratch that|stop listening)$/.test(plain))
			return { kind: plain.startsWith("send") ? "send" : plain === "scratch that" ? "scratch" : "sleep" };
		const sent = /^(.*?\S)[\s.,!?]+(?:and )?send it[.!]?$/is.exec(text);
		// The mark that ended the sentence before "send it" is the message's.
		if (sent?.[1] !== undefined) return { kind: "write", text: endOf(text, sent[1]), send: true };
		return { kind: "write", text, send: false };
	}

	const slot = /^(?:(?:open|go to|switch to|show) )?(?:slot|thread|number) (\w+)$/.exec(plain);
	const number = slot === null ? undefined : numberOf(slot[1] ?? "");
	if (number !== undefined && number >= 1 && number <= 9) return { kind: "slot", number };

	const result =
		/^(?:open|show(?: me)?)(?: the)? (?:(first|second|third|fourth|fifth)(?: one| result| link| page)?|(?:result|link) (\w+))$/.exec(
			plain,
		);
	if (result !== null && (said.results ?? 0) > 0) {
		const at = result[1] === undefined ? numberOf(result[2] ?? "") : PLACES.indexOf(result[1]) + 1;
		if (at !== undefined && at >= 1 && at <= (said.results ?? 0)) return { kind: "result", number: at };
	}

	for (const [order, kind] of ORDERS) if (order.test(plain)) return { kind };
	const scroll = /^(?:scroll|page|go)(?: to)?(?: the)? (up|down|top|bottom)$/.exec(plain);
	if (scroll !== null) return { kind: "scroll", to: scroll[1] as "up" };

	const made =
		/^(?:(?:start|open|create|make) )?(?:a )?new (?:thread|session|chat)(?: (?:in|and|on|for|at|with) (.+))?$/.exec(
			plain,
		);
	if (made !== null) {
		if (made[1] === undefined) return { kind: "new", project: undefined };
		const project = best(made[1], said.projects);
		if (project !== undefined) return { kind: "new", project };
	}

	const open = /^(?:open|go to|switch to|show me|show)(?: the| my)? (.+?)(?: thread| project)?$/.exec(plain);
	if (open?.[1] !== undefined) {
		// "Go to" is said to a place and hardly to an agent, so there one word may be misheard ("PR" as "PWAR").
		const slips = /^(go|switch) to /.test(plain) ? 1 : 0;
		const thread = best(open[1], said.threads, slips);
		if (thread !== undefined) return { kind: "thread", ...thread };
		const project = best(open[1], said.projects, slips);
		if (project !== undefined) return { kind: "project", ...project };
	}
	const bare = (words: string) => words.replace(/^(?:run|open|show) (?:the )?/, "");
	const command =
		said.commands.find(({ name }) => plainOf(name) === plain) ??
		said.commands.find(({ name }) => bare(plainOf(name)) === bare(plain));
	if (command !== undefined) return { kind: "command", ...command };

	const literal = /^(?:type|dictate)[:,]?\s+(\S.*)$/is.exec(text);
	if (literal?.[1] !== undefined) return { kind: "write", text: capital(literal[1]), send: false };
	return { kind: "ask", text };
}

/** While a request is shown, only an answer to it counts: nothing is written, opened or sent. */
function answered(plain: string, choices: readonly string[]): Intent {
	if (/^(yes )?confirm(ed)?$/.test(plain)) return { kind: "confirm" };
	if (/^(cancel|close|never ?mind|not now|go back)$/.test(plain)) return { kind: "close" };
	const option = /^(?:option|choice|number|answer) (\w+)$/.exec(plain);
	const at = option === null ? undefined : numberOf(option[1] ?? "");
	if (at !== undefined && at >= 1 && at <= choices.length) return { kind: "choose", at: at - 1 };
	const same = choices.findIndex((choice) => plainOf(choice) === plain);
	if (same >= 0) return { kind: "choose", at: same };
	if (/^(decline|deny|reject|refuse|no)( it| that)?$/.test(plain)) return { kind: "decline" };
	return { kind: "unclear" };
}

/** Lower case words and numbers alone. */
export function plainOf(text: string): string {
	return text
		.toLowerCase()
		.normalize("NFKD")
		.replace(/\p{M}/gu, "")
		.replace(/[^\p{L}\p{N}]+/gu, " ")
		.trim();
}

function numberOf(word: string): number | undefined {
	const at = NUMBERS.indexOf(word);
	const digit = at >= 0 ? String(at) : (HEARD[word] ?? word);
	return /^\d+$/.test(digit) ? Number(digit) : undefined;
}

/**
 * The one of `all` that `query` names: every word said is in its name but `slips` of them, of which at least one is
 * long, and no other name fits as well. Two that fit alike are none: opening the wrong one is worse than asking again.
 */
export function best(query: string, all: readonly Named[], slips = 0): Named | undefined {
	const words = wordsOf(query);
	let found: Named | undefined;
	let top = 0;
	let tied = false;
	for (const each of all) {
		const name = wordsOf(each.name);
		const fit = words.filter((word) => name.some((part) => alike(word, part)));
		const missed = words.length - fit.length;
		if (fit.length === 0 || missed > slips || (missed > 0 && !fit.some(({ length }) => length >= 5))) continue;
		const score = fit.length / name.length - missed;
		if (found !== undefined && score === top) tied = true;
		if (found === undefined || score > top) [found, top, tied] = [each, score, false];
	}
	return tied ? undefined : found;
}

/** The words that count, letters said one by one as one: "P R" is "PR". */
function wordsOf(text: string): readonly string[] {
	return plainOf(text)
		.replace(/\b(\p{L}) (?=\p{L}\b)/gu, "$1")
		.split(" ")
		.filter((word) => word !== "" && !SMALL.has(word));
}

const SMALL = new Set(["the", "a", "an", "of", "for", "to", "and", "in", "on"]);

/** Whether `heard` is `word`: the same, its start, or one letter off in a longer one. */
function alike(heard: string, word: string): boolean {
	if (heard === word) return true;
	if (/\d/.test(heard + word)) return false;
	if (heard.length >= 4 && word.startsWith(heard)) return true;
	return heard.length >= 5 && word.length >= 5 && within1(heard, word);
}

function within1(a: string, b: string): boolean {
	if (Math.abs(a.length - b.length) > 1) return false;
	let at = 0;
	while (at < a.length && a[at] === b[at]) at++;
	const [x, y] = [a.slice(at), b.slice(at)];
	return x.slice(1) === y.slice(1) || x.slice(1) === y || x === y.slice(1);
}

const capital = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

function endOf(text: string, message: string): string {
	const mark = text.charAt(message.length);
	return /[.!?]$/.test(message) || !/[.!?]/.test(mark) ? message : message + mark;
}
