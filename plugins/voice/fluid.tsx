// How the panel's words and size change: words are decoded from their start, a new height is grown into.
import { Fragment, type RefObject, useEffect, useLayoutEffect, useRef, useState } from "react";
import { calm } from "./reticle.ts";
import styles from "./voice.module.css";

const SIGNS = "▚▞▙▟01<>/\\#%";
const FRAME_MS = 28;

/** `text` decoded from its start; assistive technology and the layout have it whole from the first moment. */
export function Decoded({ text }: { readonly text: string }) {
	// Long words take little longer than short ones.
	const frames = Math.min(18, 6 + Math.ceil(text.length / 8));
	const [frame, setFrame] = useState(() => (calm() ? frames : 0));
	useEffect(() => {
		if (frame >= frames) return;
		const next = setTimeout(() => setFrame(frame + 1), FRAME_MS);
		return () => clearTimeout(next);
	}, [frame, frames]);
	if (frame >= frames) return text;
	const known = Math.floor((text.length * frame) / frames);
	const noise = [...text.slice(known, known + 7)]
		.map((sign, at) => (sign === " " ? " " : SIGNS[(at * 5 + frame * 7) % SIGNS.length]))
		.join("");
	return (
		<span className={styles.decoding}>
			<span className={styles.whole}>{text}</span>
			<span aria-hidden>
				{text.slice(0, known)}
				<span className={styles.noise}>{noise}</span>
			</span>
		</span>
	);
}

/** Lets `box` grow or shrink into the height its content has now, from the one it had. */
export function useFluidHeight(box: RefObject<HTMLElement | null>): void {
	const before = useRef<number>(undefined);
	useLayoutEffect(() => {
		const element = box.current;
		if (element === null) return;
		const running = element.getAnimations().find(({ id }) => id === "height");
		// Interrupted, it goes on from where it is.
		const from = running === undefined ? before.current : element.getBoundingClientRect().height;
		running?.cancel();
		const to = element.getBoundingClientRect().height;
		before.current = to;
		if (from === undefined || Math.abs(from - to) < 2 || calm()) return;
		element.animate([{ height: `${from}px` }, { height: `${to}px` }], {
			id: "height",
			duration: 240,
			easing: "cubic-bezier(.22,1,.36,1)",
		});
	});
}

/** What is said, as subtitles: each sentence fills with light while it is spoken, those to come wait dimmed. */
export function Subtitle({
	saying,
}: {
	readonly saying: { readonly at: number; readonly ms: number; readonly all: readonly string[] };
}) {
	const { at, all } = saying;
	const now = useRef<HTMLSpanElement>(null);
	useEffect(() => {
		if (calm()) return;
		const [dark, lit] = ["0% 100%, 100% 100%", "100% 100%, 100% 100%"];
		const filling = now.current?.animate([{ backgroundSize: dark }, { backgroundSize: lit }], saying.ms);
		return () => filling?.cancel();
	}, [saying]);
	return all.map((sentence, each) => (
		// biome-ignore lint/suspicious/noArrayIndexKey: a sentence is its place in what is said
		<Fragment key={each}>
			{each === 0 ? "" : " "}
			<span
				className={each === at ? styles.spoken : each > at ? styles.ahead : undefined}
				ref={each === at ? now : undefined}
			>
				{sentence}
			</span>
		</Fragment>
	));
}
