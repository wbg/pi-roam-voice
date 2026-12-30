// The page's line to the operator: a session of the person's own whose agent reads what they said and what their page
// shows, and answers what to say and do (`operator-prompt.ts`). It is held only around use, as holding it runs its worker.
import { sessionOf, uuidv7, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import type { ModelChoice } from "@earendil-works/pi-roam/v1/harness";
import { AgentConversation, ROOT_MAIN } from "@earendil-works/pi-roam/v1/sessions";
import { type ConversationView, useAction, useHeld } from "@earendil-works/pi-roam/v1/web";
import { type SessionModelsHold, useSessionModels } from "@earendil-works/pi-roam/v1/web/providers";
import { useCallback, useEffect, useMemo, useRef } from "react";

const VIEW = ["view"] as const;
const LONGEST_MS = 60_000;

/** The quick, cheap models, the best first. */
const QUICK = [/^claude-haiku-5/, /haiku/, /^gpt-6-luna/, /flash/, /luna/];

export function quickModel(hold: SessionModelsHold): ModelChoice | undefined {
	if (hold.kind !== "ready") return undefined;
	for (const quick of [...QUICK, /./])
		for (const { provider, models } of hold.rows) {
			const model = models.find((each) => quick.test(each.model));
			if (model !== undefined) return { provider, model: model.model, thinking: "off" };
		}
	return undefined;
}

export const useQuickModel = (pi: WorkspaceId | undefined): ModelChoice | undefined => {
	const hold = useSessionModels(pi, "new");
	return useMemo(() => quickModel(hold), [hold]);
};

/** Asks the operator: answers its words; rejects when it fails or can't be reached. `session`: none, nothing is held. */
export function useOperator(session: string | undefined): (text: string) => Promise<string> {
	const params = useMemo(
		() =>
			session === undefined ? undefined : { session: sessionOf(session as WorkspaceId), conversation: ROOT_MAIN },
		[session],
	);
	const hold = useHeld(AgentConversation, params, VIEW);
	const held = hold.kind === "ready" ? hold.held : undefined;
	const { overlap } = useAction(held);
	// The feed sends Durable's own shapes, untyped.
	const entries = (held?.data.view as ConversationView | null | undefined)?.entries;
	const now = useRef({ held, entries });
	const waiting = useRef(new Set<() => void>());
	useEffect(() => {
		now.current = { held, entries };
		for (const look of [...waiting.current]) look();
	}, [held, entries]);
	return useCallback(
		async (text) => {
			const until = <T>(found: () => T | undefined) =>
				new Promise<T>((resolve, reject) => {
					const end = () => {
						clearTimeout(late);
						waiting.current.delete(look);
					};
					const late = setTimeout(() => {
						end();
						reject(new Error("voice: the operator did not answer"));
					}, LONGEST_MS);
					const look = () => {
						try {
							const value = found();
							if (value === undefined) return;
							end();
							resolve(value);
						} catch (error) {
							end();
							reject(error);
						}
					};
					waiting.current.add(look);
					look();
				});
			const { conversation, before } = await until(() => {
				const { held, entries } = now.current;
				if (held === undefined || entries === undefined) return undefined;
				return { conversation: held, before: entries.at(-1)?.id ?? 0 };
			});
			const send = conversation.can.send;
			if (send === undefined) throw new Error("voice: the operator can't be written to");
			const sent = await overlap((ctx) =>
				send.submit({ parts: [text], whenBusy: "followUp", requestId: uuidv7() }, ctx),
			);
			if (sent.kind !== "done") throw new Error("voice: the operator refused the words");
			return until(() => {
				for (const { id, kind, model } of now.current.entries ?? []) {
					if (id <= before || kind !== "pi.assistant") continue;
					const message = model?.[0];
					if (message?.role !== "assistant" || message.stopReason === "toolUse") continue;
					if (message.stopReason === "error" || message.stopReason === "aborted")
						throw new Error(message.errorMessage ?? "voice: the operator failed");
					return message.content.map((part) => (part.type === "text" ? part.text : "")).join("");
				}
				return undefined;
			});
		},
		[overlap],
	);
}
