// What a step reaches for that no page shows: another thread's latest answer, a place to start a thread in. Each is held as
// the person, by a hook that follows what was asked for last, so nobody reads or makes here what they may not.
import { PI_WORKSPACE, sessionOf, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import type { ModelChoice } from "@earendil-works/pi-roam/v1/harness";
import {
	AgentConversation,
	ROOT_MAIN,
	type SessionSummary,
	SessionWorkspace,
} from "@earendil-works/pi-roam/v1/sessions";
import { type ConversationView, useAction, useHeld, useWorkspace } from "@earendil-works/pi-roam/v1/web";
import { firstOffered, useSessionModels } from "@earendil-works/pi-roam/v1/web/providers";
import { useNearestDefaults } from "@earendil-works/pi-roam/v1/web/sessions";
import { useEffect, useRef, useState } from "react";

const VIEW = ["view"] as const;
const NO_READ = [] as const;
const LONGEST_MS = 10_000;
const ANSWER_MAX = 1500;
/** The most of a thread's talk, and of one message in it. */
const TALK_MAX = 6000;
const PART_MAX = 600;

/** `find`'s value once it has one, looked for as the page draws; `undefined`: not in time. */
async function soon<T>(find: () => T | undefined): Promise<T | undefined> {
	for (const end = performance.now() + LONGEST_MS; performance.now() < end; ) {
		const found = find();
		if (found !== undefined) return found;
		await new Promise((done) => setTimeout(done, 60));
	}
	return undefined;
}

type Of = { readonly session: WorkspaceId; readonly summary: Readonly<Record<string, unknown>> | null };

/** Reads the last answer of a thread's agent, or (`all`) its talk of late, cut to what the operator needs; `undefined`: none, or
 * not for this person. */
export function useTalk(): (of: Of, all: boolean) => Promise<string | undefined> {
	const [of, setOf] = useState<Of>();
	const main = (of?.summary as SessionSummary | null | undefined)?.main ?? ROOT_MAIN;
	const hold = useHeld(
		AgentConversation,
		of === undefined ? undefined : { session: sessionOf(of.session), conversation: main },
		VIEW,
	);
	const view = hold.kind === "ready" ? (hold.held.data.view as ConversationView | null) : undefined;
	const now = useRef({ of, view, gone: false });
	useEffect(() => {
		now.current = { of, view, gone: hold.kind === "unavailable" || hold.kind === "failed" };
	});
	return async (asked, all) => {
		setOf(asked);
		const text = await soon(() => {
			if (now.current.of !== asked) return undefined;
			if (now.current.gone) return "";
			return now.current.view ? (all ? talkOf : lastAnswerOf)(now.current.view) : undefined;
		});
		setOf(undefined);
		return text || undefined;
	};
}

function lastAnswerOf({ entries }: ConversationView): string {
	for (const { kind, model } of entries.toReversed()) {
		const message = kind === "pi.assistant" ? model?.[0] : undefined;
		if (message?.role !== "assistant" || message.stopReason === "toolUse") continue;
		const text = message.content.map((part) => (part.type === "text" ? part.text : "")).join("");
		if (text.trim() !== "") return text.length > ANSWER_MAX ? `${text.slice(0, ANSWER_MAX)}…` : text;
	}
	return "";
}

type Part = string | { readonly type: string; readonly text?: string };
const wordsOf = (content: string | readonly Part[]): string =>
	typeof content === "string"
		? content
		: content
				.map((part) => (typeof part === "string" ? part : part.type === "text" ? (part.text ?? "") : ""))
				.join("");

/** What was said to and by the agent of late, the newest kept, each cut: its steps between are left out. */
export function talkOf({ entries }: Pick<ConversationView, "entries">): string {
	const lines: string[] = [];
	let left = TALK_MAX;
	for (const { model } of entries.toReversed()) {
		const message = model?.[0];
		if (message?.role !== "user" && message?.role !== "assistant") continue;
		// An input starts with blocks that say who sent it.
		const said = wordsOf(message.content)
			.replace(/<(sender|chat|mention)\b[^>]*(?:\/>|>[\s\S]*?<\/\1>)/g, "")
			.replace(/\s+/g, " ")
			.trim();
		if (said === "") continue;
		const line = `${message.role === "user" ? "TO IT" : "ITS AGENT"}: ${said.length > PART_MAX ? `${said.slice(0, PART_MAX)}…` : said}`;
		left -= line.length;
		if (left < 0) break;
		lines.unshift(line);
	}
	return lines.join("\n");
}

export type NewThread = {
	readonly place: WorkspaceId;
	readonly name: string | undefined;
	readonly model: ModelChoice | undefined;
};

/** Makes a thread as the start screen does: its model and privacy the place's defaults, where nothing else was said. */
export function useStartThread(untitled: string): (thread: NewThread) => Promise<WorkspaceId | undefined> {
	const [place, setPlace] = useState<WorkspaceId>();
	const held = useWorkspace(place, NO_READ);
	const offered = useSessionModels(place, "new");
	const nearest = useNearestDefaults(place ?? PI_WORKSPACE);
	const { overlap } = useAction(held.kind === "ready" ? held.held : undefined);
	const now = useRef({ place, held, offered, nearest, overlap });
	useEffect(() => {
		now.current = { place, held, offered, nearest, overlap };
	});
	return async ({ place: asked, name, model }) => {
		setPlace(asked);
		const known = await soon(() => {
			const { place, held, offered, nearest } = now.current;
			if (place !== asked || held.kind === "loading" || offered.kind === "loading" || nearest.kind === "loading")
				return undefined;
			return { held, offered, nearest };
		});
		// Defaults that can't be read may keep threads Private: then nothing is made against them.
		const make = known?.held.kind === "ready" ? known.held.held.can.make : undefined;
		if (make === undefined || known?.nearest.kind !== "ready") return undefined;
		const { defaults } = known.nearest;
		const rows = known.offered.kind === "ready" ? known.offered.rows : undefined;
		const chosen = model ?? defaults?.model ?? firstOffered(rows);
		if (!chosen) return undefined;
		const input = {
			model: chosen,
			...(defaults?.shared === false ? { shared: false } : {}),
			...(name === undefined ? { nameFromFirstMessage: true } : {}),
		};
		const made = await now.current.overlap((ctx) =>
			make.makeWorkspace({ kind: SessionWorkspace.name, name: name ?? untitled, input }, ctx),
		);
		return made.kind === "done" ? made.value.workspace : undefined;
	};
}
