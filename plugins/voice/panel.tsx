// The Infolink: what voice hears and did, at the top of the window.
import { Button, IconButton } from "@earendil-works/elanor-react";
import { CloseIcon, PiMark, useMessages } from "@earendil-works/pi-roam/v1/web";
import { useEffect, useRef, useState } from "react";
import { Decoded, Subtitle, useFluidHeight } from "./fluid.tsx";
import { EXAMPLES, messages } from "./messages.ts";
import { RequestToAnswer } from "./request-card.tsx";
import { Setup } from "./setup.tsx";
import { bandsOf } from "./signal.ts";
import { sound, type VoiceState } from "./state.ts";
import styles from "./voice.module.css";

export function Panel({
	state,
	leaving,
	onClose,
	onConfirm,
	onDownload,
	onSettled,
	onTalk,
	onTry,
	understands,
	muted,
}: {
	readonly state: VoiceState;
	/** On its way out: it only shows. */
	readonly leaving: boolean;
	readonly onClose: () => void;
	readonly onConfirm: (yes: boolean) => void;
	readonly onDownload: () => void;
	readonly onSettled: () => void;
	/** Switches Pi's voice, fetching it the first time. */
	readonly onTalk: () => void;
	/** Ends the setup with a first word. */
	readonly onTry: () => void;
	/** Whether Pi has a model for the operator. */
	readonly understands: boolean;
	readonly muted: boolean;
}) {
	const { t } = useMessages(messages);
	const {
		mic,
		thinking,
		stay,
		told,
		setup,
		asked,
		help,
		dictating,
		working,
		pending,
		talking,
		saying,
		mouth,
		machine,
		results,
	} = state;
	const box = useRef<HTMLElement>(null);
	useFluidHeight(box);
	const busy = thinking > 0 || working !== undefined;
	const on = mic !== "off" || busy || talking;
	const phase = talking
		? t("talking")
		: working !== undefined
			? t("working")
			: thinking > 0
				? t("thinking")
				: mic === "opening"
					? t("opening")
					: t("listening");
	return (
		<>
			<div aria-hidden className={styles.sight} data-on={on && !leaving ? "" : undefined} />
			<aside
				aria-label={t("talk")}
				className={styles.panel}
				data-asks={pending !== undefined || asked !== undefined || setup !== undefined ? "" : undefined}
				data-leaving={leaving ? "" : undefined}
				data-voice-panel={leaving ? "off" : mic}
				inert={leaving}
				ref={box}
			>
				{on ? (
					<div className={styles.link}>
						<Portrait />
						<div className={styles.line}>
							<span className={styles.phase}>
								<Decoded key={phase} text={phase} />
							</span>
							{mic === "on" && !talking ? <Clock /> : null}
						</div>
						<Signal busy={busy && !talking} />
					</div>
				) : null}
				{on && (dictating || stay) ? (
					<span className={styles.hint}>{t(dictating ? "dictates" : "stays")}</span>
				) : null}
				{working === undefined ? null : (
					<div className={styles.said}>
						<span className={styles.who}>{t("you")}</span>
						<q className={styles.heard} data-voice-working="">
							{working}
						</q>
					</div>
				)}
				<div aria-live="polite" className={styles.told}>
					{told === undefined ? null : (
						<>
							{told.heard === "" ? null : (
								<div className={styles.said}>
									<span className={styles.who}>{t("you")}</span>
									<q className={styles.heard}>{told.heard}</q>
								</div>
							)}
							<div className={styles.said}>
								<span className={styles.who} data-pi="">
									{t("pi")}
								</span>
								<span data-good={told.good} data-voice-did="">
									{saying !== undefined && saying.all.join(" ") === told.did ? (
										<Subtitle saying={saying} />
									) : (
										<Decoded key={told.did} text={told.did} />
									)}
								</span>
							</div>
						</>
					)}
				</div>
				{results === undefined ? null : (
					<div className={styles.results} data-voice-results="">
						<span className={styles.who}>{t("searchTitle")}</span>
						<ol>
							{results.map(({ url, title }) => (
								<li key={url}>
									<a href={url} rel="noopener noreferrer" target="_blank">
										{title}
									</a>
									<span>{new URL(url).hostname}</span>
								</li>
							))}
						</ol>
					</div>
				)}
				{pending === undefined ? null : (
					<div className={styles.request} data-voice-pending="">
						<span className={styles.phase}>{t("pending")}</span>
						<strong>{pending}</strong>
						<div className={styles.answers}>
							<Button hierarchy="secondary" onClick={() => onConfirm(false)}>
								{t("cancel")}
							</Button>
							<Button hierarchy="primary" onClick={() => onConfirm(true)}>
								{t("confirm")}
							</Button>
						</div>
						<p className={styles.hint}>{t("pendingHint")}</p>
					</div>
				)}
				{asked === undefined ? null : <RequestToAnswer key={asked} onSettled={onSettled} request={asked} />}
				{setup === undefined ? null : (
					<Setup
						hex={setup}
						machine={machine}
						mouth={mouth}
						onDownload={onDownload}
						onTalk={onTalk}
						onTry={onTry}
						understands={understands}
					/>
				)}
				{help ? (
					<div className={styles.help} data-voice-help="">
						<strong>{t("helpTitle")}</strong>
						<ul>
							{EXAMPLES.map((each) => (
								<li key={each}>{each}</li>
							))}
						</ul>
						<span>{t("helpWrite")}</span>
					</div>
				) : null}
				{mouth === undefined || mouth === "no-uv" || setup !== undefined ? null : (
					<IconButton
						aria-label={t("talkBack")}
						aria-pressed={!muted && mouth === "ready"}
						className={styles.talk}
						data-voice-talk={mouth}
						density="compact"
						disabled={mouth === "fetching"}
						hierarchy="tertiary"
						onClick={onTalk}
						title={t(
							mouth === "fetching"
								? "talkFetching"
								: mouth !== "ready"
									? "talkFetch"
									: muted
										? "talkBack"
										: "talkMute",
						)}
					>
						<SpeakerIcon off={muted || mouth !== "ready"} />
					</IconButton>
				)}
				<IconButton
					aria-label={t("close")}
					className={styles.close}
					density="compact"
					hierarchy="tertiary"
					onClick={onClose}
				>
					<CloseIcon />
				</IconButton>
			</aside>
		</>
	);
}

/** How long it has been listening, in seconds: five steps a second, as text. */
function Clock() {
	const [since] = useState(() => performance.now());
	const [now, setNow] = useState(since);
	useEffect(() => {
		const timer = setInterval(() => setNow(performance.now()), 200);
		return () => clearInterval(timer);
	}, []);
	return (
		<span aria-hidden className={styles.clock}>
			{((now - since) / 1000).toFixed(1).padStart(4, "0")}
		</span>
	);
}

/** Who is on the line, as a caller's picture: Pi's mark on facets that light up with whoever speaks. */
function Portrait() {
	const light = useRef<SVGSVGElement>(null);
	useEffect(
		() =>
			sound.listen((block) => {
				const loud = Math.sqrt(block.reduce((sum, sample) => sum + sample * sample, 0) / Math.max(1, block.length));
				// Its transition carries it from one block to the next.
				if (light.current !== null) light.current.style.opacity = Math.min(1, loud * 7).toFixed(2);
			}),
		[],
	);
	return (
		<div aria-hidden className={styles.portrait}>
			<svg aria-hidden="true" className={styles.facets} preserveAspectRatio="none" viewBox="0 0 80 100">
				{FACETS.map(([points, shade]) => (
					<path d={points} fill="currentColor" fillOpacity={shade} key={points} />
				))}
			</svg>
			<svg aria-hidden="true" className={styles.light} preserveAspectRatio="none" ref={light} viewBox="0 0 80 100">
				{FACETS.map(([points, shade]) => (
					<path d={points} fill="currentColor" fillOpacity={0.12 + shade * 2.6} key={points} />
				))}
			</svg>
			<PiMark size={34} />
		</div>
	);
}

/** Facets of a cut stone, each with its share of the light. */
const FACETS: readonly (readonly [string, number])[] = [
	["M0 0H40L22 34Z", 0.1],
	["M40 0H80L58 30Z", 0.2],
	["M40 0L58 30L22 34Z", 0.05],
	["M0 0L22 34L0 58Z", 0.17],
	["M80 0V52L58 30Z", 0.08],
	["M22 34L58 30L44 66Z", 0.13],
	["M0 58L22 34L44 66Z", 0.07],
	["M80 52L58 30L44 66Z", 0.18],
	["M0 58L44 66L18 100H0Z", 0.13],
	["M44 66L18 100H62Z", 0.21],
	["M80 52L44 66L62 100H80Z", 0.06],
];

/** A column and its gap, a cell and its gap (CSS px). */
const COLUMN = 4;
const CELL = 3;
/** How long a block of sound is (`ear.ts`). */
const BLOCK_MS = 64;

/** What is heard, drawn as each block of sound comes, and only then. */
function Signal({ busy }: { readonly busy: boolean }) {
	const canvas = useRef<HTMLCanvasElement>(null);
	useEffect(() => {
		const element = canvas.current;
		const pen = element?.getContext("2d");
		if (!element || !pen) return;
		const scale = devicePixelRatio;
		const { width, height } = element.getBoundingClientRect();
		element.width = Math.round(width * scale);
		element.height = Math.round(height * scale);
		const column = Math.round(COLUMN * scale);
		const cell = Math.round(CELL * scale);
		const gap = Math.max(1, Math.round(scale));
		const middle = Math.round(element.height / 2);
		pen.fillStyle = getComputedStyle(element).color;
		const line = (from: number) => {
			pen.globalAlpha = 0.35;
			pen.fillRect(from, middle - gap, element.width - from, gap);
		};
		line(0);
		const step = [{ transform: "none" }, { transform: `translateX(${-column / scale}px)` }];
		return sound.listen((block, rate) => {
			// The picture moves on by a column; only the new one is drawn.
			pen.globalAlpha = 1;
			pen.globalCompositeOperation = "copy";
			pen.drawImage(element, -column, 0);
			pen.globalCompositeOperation = "source-over";
			const left = element.width - column;
			line(left);
			bandsOf(block, rate).forEach((strength, at) => {
				if (strength < 0.12) return;
				pen.globalAlpha = Math.min(1, strength ** 1.5 + 0.08);
				for (const top of [middle + at * cell, middle - (at + 1) * cell])
					if (top >= 0 && top + cell <= element.height) pen.fillRect(left, top, column - gap, cell - gap);
			});
			// Between two columns the picture slides on, so it flows rather than ticks.
			element.animate(step, { duration: BLOCK_MS, fill: "forwards" });
		});
	}, []);
	return (
		<div aria-hidden className={styles.signal} data-busy={busy ? "" : undefined}>
			<canvas ref={canvas} />
		</div>
	);
}

function SpeakerIcon({ off }: { readonly off: boolean }) {
	return (
		<svg
			aria-hidden="true"
			fill="none"
			height="20"
			stroke="currentColor"
			strokeWidth="2"
			viewBox="0 0 20 20"
			width="20"
		>
			<path d="M3 8v4h3l4 3V5L6 8z" fill="currentColor" />
			<path d={off ? "M13 8l4 4M17 8l-4 4" : "M13 7.5a3.5 3.5 0 0 1 0 5M15 5a7 7 0 0 1 0 10"} />
		</svg>
	);
}
