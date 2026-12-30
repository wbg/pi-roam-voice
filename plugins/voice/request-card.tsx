// A request, shown for a spoken yes: Pi's own card with its own form, so what is answered is what is read, checked as any
// answer is. Voice only presses that form's buttons.
import { Question, type RequestId } from "@earendil-works/pi-roam/v1";
import { RequestSheet, useMessages, useRequest } from "@earendil-works/pi-roam/v1/web";
import { useEffect, useRef } from "react";
import { messages } from "./messages.ts";
import styles from "./voice.module.css";

/** What a spoken yes may answer: a command to run, a question with choices. Never a role or admin access. */
const COMMANDS: ReadonlySet<string> = new Set(["rwbg.ask-first.bash", "badlogic.approvals.bash"]);

type Asked = { readonly type: string; readonly input: unknown };

export const answerable = (asked: Asked): boolean =>
	COMMANDS.has(asked.type) || (asked.type === Question.name && choicesOf(asked).length > 0);

/** A question's choices as its form lists them; none for a yes or no. */
export function choicesOf({ input }: Asked): readonly string[] {
	const choices =
		typeof input === "object" && input !== null ? (input as { readonly choices?: unknown }).choices : undefined;
	return Array.isArray(choices) ? [...new Set(choices.filter((each) => typeof each === "string"))] : [];
}

/** Presses the shown card's yes, its no, or a choice by its place: whether that button was there to press. */
export function answerCard(how: "yes" | "no" | number): boolean {
	const card = document.querySelector("[data-voice-request]");
	const yes = [...(card?.querySelectorAll<HTMLButtonElement>('button[data-hierarchy="primary"]') ?? [])].at(-1);
	const button =
		typeof how === "number"
			? card?.querySelectorAll<HTMLElement>("[role=radio]")[how]
			: how === "yes"
				? yes
				: yes?.parentElement?.querySelector<HTMLButtonElement>('button:not([data-hierarchy="primary"])');
	if (!button || (button instanceof HTMLButtonElement && button.disabled)) return false;
	button.click();
	return true;
}

/** Whether the shown card has a choice picked. */
export const choiceMade = (): boolean =>
	document.querySelector('[data-voice-request] [role=radio][aria-checked="true"]') !== null;

export function RequestToAnswer({
	request,
	onSettled,
}: {
	readonly request: RequestId;
	readonly onSettled: () => void;
}) {
	const { t } = useMessages(messages);
	const state = useRequest(request);
	const over = state.view?.outcome != null || state.view?.youAnswered === true || state.unavailable;
	const settled = useRef(onSettled);
	useEffect(() => {
		settled.current = onSettled;
	});
	useEffect(() => {
		if (over) settled.current();
	}, [over]);
	return (
		<div className={styles.request} data-voice-request={request}>
			<RequestSheet state={state} />
			<p className={styles.hint}>{t("confirmHint")}</p>
		</div>
	);
}
