// The first steps on a new machine: Hex, its speech model, Pi's own voice for who wants it, a first word. What is done is
// ticked off by itself (`hold.tsx` looks every few seconds); nothing is installed or fetched without a press or a command
// the person runs.
import { Button, CopyButton } from "@earendil-works/elanor-react";
import { useMessages } from "@earendil-works/pi-roam/v1/web";
import { type ReactNode, useState } from "react";
import type { HexStatus, MachineInfo, MouthStatus } from "./contract.ts";
import { messages } from "./messages.ts";
import styles from "./voice.module.css";

type StepState = "done" | "now" | "later";

export function Setup({
	hex,
	mouth,
	machine,
	understands,
	onDownload,
	onTalk,
	onTry,
}: {
	readonly hex: HexStatus;
	readonly mouth: MouthStatus["kind"] | undefined;
	readonly machine: MachineInfo | undefined;
	readonly understands: boolean;
	readonly onDownload: () => void;
	readonly onTalk: () => void;
	readonly onTry: () => void;
}) {
	const { t } = useMessages(messages);
	const [skipped, setSkipped] = useState(false);
	const { kind } = hex;
	const installed = kind === "no-model" || kind === "downloading" || kind === "ready";
	const hears = kind === "ready";
	const spoken = mouth === "ready" || skipped;
	const host = machine?.host ?? t("thisHost");
	return (
		<section aria-label={t("setupTitle")} className={styles.setup} data-voice-setup={kind}>
			<strong className={styles.phase}>{t("setupTitle")}</strong>
			<p>{t("setupWhere", host, machine?.system ?? "")}</p>
			<ol className={styles.steps}>
				<Step name="hex" state={installed ? "done" : "now"} title={t("hexTitle")}>
					<p>{t("hexWhat")}</p>
					{kind === "other" ? <p data-trouble="">{t("hexOther")}</p> : null}
					{kind === "failed" ? (
						<>
							<p data-trouble="">{t("hexFailed")}</p>
							<Command text="hex --version" />
						</>
					) : machine === undefined ? null : (
						<HowTo host={host} none={t("hexNone")} way={machine.hex} />
					)}
					<p>{t("setupLooks")}</p>
				</Step>
				<Step name="model" state={hears ? "done" : installed ? "now" : "later"} title={t("modelTitle")}>
					<p>{t("modelWhat")}</p>
					{kind === "downloading" ? (
						<>
							<div
								aria-label={t("downloading", hex.percent)}
								aria-valuemax={100}
								aria-valuemin={0}
								aria-valuenow={hex.percent}
								className={styles.bar}
								role="progressbar"
							>
								<span style={{ inlineSize: `${hex.percent}%` }} />
							</div>
							<p>
								{t("downloading", hex.percent)}. {t("goesOn")}
							</p>
						</>
					) : (
						<>
							{hex.again ? <p data-trouble="">{t("modelAgain")}</p> : null}
							<Button hierarchy="primary" onClick={onDownload}>
								{t("download")}
							</Button>
						</>
					)}
				</Step>
				<Step
					name="mouth"
					state={spoken ? "done" : hears ? "now" : "later"}
					title={t("mouthTitle")}
					mark={mouth === "ready" ? undefined : t("stepSkipped")}
				>
					<p>{t("mouthWhat")}</p>
					{mouth === "no-uv" ? (
						<>
							<p>{t("uvWhat")}</p>
							{machine === undefined ? null : <HowTo host={host} none="" way={machine.uv} />}
						</>
					) : mouth === "fetching" ? (
						<p>
							{t("talkFetching")} {t("goesOn")}
						</p>
					) : null}
					{mouth === "failed" ? <p data-trouble="">{t("mouthAgain")}</p> : null}
					<div className={styles.answers}>
						{mouth === "fetching" ? null : (
							<Button hierarchy="secondary" onClick={() => setSkipped(true)}>
								{t("skip")}
							</Button>
						)}
						{mouth === "absent" || mouth === "failed" ? (
							<Button hierarchy="primary" onClick={onTalk}>
								{t("fetchVoice")}
							</Button>
						) : null}
					</div>
				</Step>
				<Step name="try" state={hears && spoken ? "now" : "later"} title={t("tryTitle")}>
					<p>{t("tryWhat")}</p>
					<p>{t("trySends")}</p>
					{understands ? null : <p data-trouble="">{t("noOperator")}</p>}
					<Button hierarchy="primary" onClick={onTry}>
						{t("try")}
					</Button>
				</Step>
			</ol>
		</section>
	);
}

/** One step: whole while it is its turn, its title alone before and after. */
function Step({
	name,
	state,
	title,
	mark,
	children,
}: {
	readonly name: string;
	readonly state: StepState;
	readonly title: string;
	/** What stands by it once it is over, where that is not "done". */
	readonly mark?: string | undefined;
	readonly children: ReactNode;
}) {
	const { t } = useMessages(messages);
	return (
		<li aria-current={state === "now" ? "step" : undefined} data-state={state} data-voice-step={name}>
			<span className={styles.stepTitle}>
				{title}
				{state === "done" ? <span className={styles.ticked}> {mark ?? t("stepDone")}</span> : null}
			</span>
			{state === "now" ? <div className={styles.stepBody}>{children}</div> : null}
		</li>
	);
}

/** How to install something on `host`, or `none`, why it can't be. */
function HowTo({
	way: { command, link },
	host,
	none,
}: {
	readonly way: MachineInfo["hex"];
	readonly host: string;
	readonly none: string;
}) {
	const { t } = useMessages(messages);
	if (command !== undefined)
		return (
			<>
				<p>{t("runThis", host)}</p>
				<Command text={command} />
			</>
		);
	if (link === undefined) return <p data-trouble="">{none}</p>;
	return (
		<p>
			{t("fetchThis", host)}{" "}
			<a href={link} rel="noreferrer" target="_blank">
				{link.replace("https://", "")}
			</a>
		</p>
	);
}

function Command({ text }: { readonly text: string }) {
	const { t } = useMessages(messages);
	return (
		<div className={styles.command}>
			<code>{text}</code>
			<CopyButton aria-label={t("copy")} density="compact" value={text} />
		</div>
	);
}
