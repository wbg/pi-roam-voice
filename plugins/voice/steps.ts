// The operator's answer, read as untrusted: only the steps named here exist, and those that take something away, let
// somebody in or change a setting wait for the person's own word, whatever the operator says.

export type Step =
	| { readonly kind: "open" | "command" | "press"; readonly ref: string }
	| { readonly kind: "type"; readonly text: string; readonly ref: string }
	| { readonly kind: "write"; readonly text: string; readonly to: string | undefined; readonly send: boolean }
	| { readonly kind: "new"; readonly ref: string | undefined }
	| {
			readonly kind: "start";
			readonly project: string | undefined;
			readonly name: string | undefined;
			readonly model: string | undefined;
			readonly message: string | undefined;
	  }
	| { readonly kind: "watch" | "forget"; readonly ref: string }
	| { readonly kind: "read"; readonly ref: string; readonly all: boolean }
	| { readonly kind: "announce"; readonly on: boolean }
	| { readonly kind: "remind"; readonly text: string; readonly in?: number; readonly at?: string }
	| { readonly kind: "search"; readonly query: string }
	| { readonly kind: "fetch"; readonly page: string }
	| { readonly kind: "scroll"; readonly to: "up" | "down" | "top" | "bottom" }
	| { readonly kind: "back" | "escape" | "stop" | "approve" };

export type Answer = { readonly say: string; readonly steps: readonly Step[]; readonly look: boolean };

const MOST = 12;

/** The answer in `text`: its JSON object, also inside a fence or words; without one, words alone. */
export function answerOf(text: string): Answer {
	const from = text.indexOf("{");
	const to = text.lastIndexOf("}");
	let read: unknown;
	try {
		read = JSON.parse(text.slice(from, to + 1));
	} catch {
		return { say: text.trim(), steps: [], look: false };
	}
	const { say, do: steps, look } = (read ?? {}) as Record<string, unknown>;
	return {
		say: typeof say === "string" ? say.trim() : "",
		steps: (Array.isArray(steps) ? steps : []).slice(0, MOST).flatMap((each) => stepOf(each) ?? []),
		look: look === true,
	};
}

function stepOf(step: unknown): Step | undefined {
	if (typeof step !== "object" || step === null) return undefined;
	const given = step as Record<string, unknown>;
	const text = (name: string) => (typeof given[name] === "string" ? (given[name] as string) : undefined);
	if (typeof given.start === "object" && given.start !== null) {
		const start = given.start as Record<string, unknown>;
		const part = (name: string, max: number) => {
			const value = start[name];
			return typeof value === "string" && value.trim() !== "" ? value.trim().slice(0, max) : undefined;
		};
		return {
			kind: "start",
			project: part("project", 20),
			name: part("name", 100),
			model: part("model", 20),
			message: part("message", 8000),
		};
	}
	const query = text("search")?.trim();
	if (query) return { kind: "search", query: query.slice(0, 300) };
	const page = text("fetch")?.trim();
	if (page) return { kind: "fetch", page: page.slice(0, 2000) };
	const reading = text("read");
	if (reading !== undefined) return { kind: "read", ref: reading, all: given.all === true };
	if (typeof given.announce === "boolean") return { kind: "announce", on: given.announce };
	const reminder = text("remind")?.trim().slice(0, 300);
	if (reminder) {
		const at = text("at");
		if (typeof given.in === "number") return { kind: "remind", text: reminder, in: given.in };
		return at === undefined ? undefined : { kind: "remind", text: reminder, at };
	}
	for (const kind of ["open", "command", "press", "watch", "forget"] as const) {
		const ref = text(kind);
		if (ref !== undefined) return { kind, ref };
	}
	const [typed, into, written] = [text("type"), text("into"), text("write")];
	if (typed !== undefined && into !== undefined) return { kind: "type", text: typed, ref: into };
	if (written?.trim()) return { kind: "write", text: written.trim(), to: text("to"), send: given.send !== false };
	if ("new" in given) return { kind: "new", ref: text("new") };
	const scroll = text("scroll");
	if (scroll === "up" || scroll === "down" || scroll === "top" || scroll === "bottom")
		return { kind: "scroll", to: scroll };
	for (const kind of ["back", "escape", "stop", "approve"] as const) if (given[kind] === true) return { kind };
	return undefined;
}

/** Words of a control or command that takes away, lets in, installs or decides. English and German, as Pi's are here. */
const WEIGHTY =
	/\b(delete|remove|archive|clear|discard|reset|revoke|withdraw|kill|close session|share|invite|role|admin|access|private|public|sign ?(in|out|up)|log ?(in|out)|install|uninstall|apply|restart|update|disable|enable|turn (on|off)|allow|approve|grant|confirm|submit|yes|save|send|key|token|secret|löschen|entfernen|archivieren|teilen|einladen|rolle|zugriff|abmelden|installieren|neu starten|erlauben|genehmigen|bestätigen|ja|senden|speichern)\b/i;

export const weighty = (label: string): boolean => WEIGHTY.test(label);

/** Whether the person named the site of `url` themselves ("node js dot org"): no page has another one fetched. */
export function mayFetch(said: string, url: string): boolean {
	if (!URL.canParse(url)) return false;
	const letters = (text: string) => text.toLowerCase().replace(/[^\p{L}\d]/gu, "");
	const site = letters(new URL(url).hostname.replace(/^www\./, ""));
	return site !== "" && letters(said.replace(/\b(dot|punkt)\b/gi, "")).includes(site);
}

/** Whether a model of this name was asked for: one nobody named could cost what nobody meant to spend. */
export function asksForModel(said: string, model: string): boolean {
	const words = said.toLowerCase().match(/[a-z]{3,}|\d+(?:\.\d+)?/g) ?? [];
	const name = new Set(model.toLowerCase().match(/[a-z]{3,}|\d+(?:\.\d+)?/g) ?? []);
	return /\bmodell?\b/i.test(said) || words.some((word) => /[a-z]/.test(word) && name.has(word));
}

/** Whether it asks for something to be started, which a session's first message goes with. */
export const asksToStart = (said: string): boolean =>
	/\b(start|begin|open|create|make|launch|spin up|new|kick off|have (a|an|another|one|two|three|some)|(need|want|get|put|use) (\w+ ){1,3}agents?|starte?|beginne?|neue[nrs]?|erstell|öffne)\b/i.test(
		said,
	);

/** Whether what a person said asks for a message to go out: without that, sending waits for their word too. */
export const asksToSend = (said: string): boolean =>
	/\b(send|tell|ask|say|write|message|reply|answer|respond|post|let .{1,40} know|schick|sag|frag|schreib|antworte)/i.test(
		said,
	);
