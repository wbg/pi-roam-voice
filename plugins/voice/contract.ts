import {
	arr,
	bool,
	int,
	method,
	obj,
	oneOf,
	opt,
	PersonId,
	Server,
	type Static,
	str,
	WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { Project } from "@earendil-works/pi-roam/v1/coding";
import { ModelChoice } from "@earendil-works/pi-roam/v1/harness";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { voicePlugin } from "./plugin.ts";

/** 16-bit mono samples a second, what Hex's models take. */
export const RATE = 16_000;
/** The longest a person may speak in one go. */
export const LONGEST_MS = 90_000;

/**
 * How Hex stands: not installed (`other`: a program of that name is, but not this one), without its speech model, fetching that (`percent`), or able to listen. `failed`: it
 * started and ended, or answers something else.
 */
export const HexStatus = obj({
	kind: oneOf("missing", "other", "no-model", "downloading", "ready", "failed"),
	percent: int({ min: 0, max: 100 }),
	/** The last try to fetch the model failed. */
	again: opt(bool()),
});
export type HexStatus = Static<typeof HexStatus>;

/** How something is installed: a command for a terminal, or a page to download it from. */
const Way = obj({ command: opt(str()), link: opt(str()) });

/** The machine Pi runs on, and how Hex and uv get there (`systems.ts`). */
export const MachineInfo = obj({ host: str(), system: str(), hex: Way, uv: Way });
export type MachineInfo = Static<typeof MachineInfo>;

/** What the web said: results, none because the free limit is reached (`busy`), or none as it failed. */
export const SearchAnswer = obj({
	kind: oneOf("found", "busy", "failed"),
	results: arr(obj({ url: str(), title: str(), text: str() })),
});
export type SearchAnswer = Static<typeof SearchAnswer>;

/** A web page as text; else why there is none: `closed`, its address is not on the public net; `empty`, it has no words. */
export const PageAnswer = obj({
	kind: oneOf("read", "closed", "refused", "missing", "unreadable", "empty", "failed"),
	url: str(),
	title: str(),
	text: str(),
});
export type PageAnswer = Static<typeof PageAnswer>;

export const MouthStatus = obj({ kind: oneOf("no-uv", "absent", "fetching", "ready", "failed") });
export type MouthStatus = Static<typeof MouthStatus>;

/** Speech to text, and text to speech, on the server's machine, for people. */
export const Speech = voicePlugin.remote("speech", {
	version: 1,
	params: {},
	hostAddress: () => Server(),
	admission: obj({ person: PersonId }),
	state: {},
	methods: {
		status: method(obj({}), HexStatus),
		/** Where Pi runs, for the first steps there. */
		machine: method(obj({}), MachineInfo),
		/** Loads the model ahead, as a recording starts. */
		wake: method(obj({}), HexStatus),
		/** Fetches the speech model: only once a person asked for it. */
		download: method(obj({}), HexStatus),
		/** A piece of recording `id`, in order: base64 of little-endian samples. `last`: answers what was said. */
		hear: method(
			obj({ id: str({ min: 1, max: 64 }), audio: str({ max: 200_000 }), last: bool() }),
			obj({ text: str() }),
		),
		/** How Pi's voice stands: `no-uv`, what it is fetched with is missing. */
		mouth: method(obj({}), MouthStatus),
		/** Fetches Pi's voice: only once a person asked for it. */
		fetchMouth: method(obj({}), MouthStatus),
		/** A sentence as sound: base64 of little-endian 16-bit samples, `rate` a second. */
		say: method(obj({ text: str({ min: 1, max: 400 }) }), obj({ rate: int({ min: 1 }), audio: str() })),
		/** Searches the web (`search.ts`). */
		search: method(obj({ query: str({ min: 1, max: 300 }) }), SearchAnswer),
		/** Reads a public web page (`webpage.ts`). */
		webpage: method(obj({ url: str({ min: 1, max: 2000 }) }), PageAnswer),
		/** The person's operator session, made where there is none or theirs is gone. */
		operator: method(obj({ model: opt(ModelChoice) }), obj({ session: WorkspaceId })),
	},
});

/** The sessions a person can name, the last spoken in first. */
export const Sessions = voicePlugin.selection("sessions", {
	kinds: [SessionWorkspace],
	depth: "below",
	sort: [{ by: "touchedAt", dir: "desc" }],
});

export const Projects = voicePlugin.selection("projects", {
	kinds: [Project],
	depth: "below",
	sort: [{ by: "touchedAt", dir: "desc" }],
});

/** The operator session's name; the HUD plugin leaves it out of its slots by it. */
export const OPERATOR_NAME = "Voice operator";
