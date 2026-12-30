// Brackets that fly from the voice panel to what voice is about to touch and lock onto it, so a person sees what it does
// before it does it. One element, moved by the compositor; none where less motion is asked for.
import styles from "./voice.module.css";

const FLY_MS = 360;
const HOLD_MS = 260;

export const calm = () => matchMedia("(prefers-reduced-motion: reduce)").matches;

/** Locks onto `element`; resolves once it is on it, the brackets fading behind that. */
export async function lockOn(element: Element | null): Promise<void> {
	if (element === null || calm()) return;
	const to = element.getBoundingClientRect();
	if (to.width === 0) return;
	const from = document.querySelector("[data-voice-panel]")?.getBoundingClientRect();
	const mark = document.createElement("div");
	mark.className = styles.reticle ?? "";
	mark.setAttribute("aria-hidden", "true");
	const pad = 6;
	const [width, height] = [to.width + 2 * pad, to.height + 2 * pad];
	Object.assign(mark.style, {
		left: `${to.left - pad}px`,
		top: `${to.top - pad}px`,
		width: `${width}px`,
		height: `${height}px`,
	});
	document.body.append(mark);
	const start =
		from === undefined
			? "scale(2.4)"
			: `translate(${from.left + from.width / 2 - to.left - to.width / 2}px,${from.top + from.height / 2 - to.top - to.height / 2}px) scale(${Math.min(5, from.width / width)},${Math.min(5, from.height / height)})`;
	const flight = mark.animate(
		[
			{ transform: start, opacity: 0 },
			{ transform: start, opacity: 1, offset: 0.12 },
			{ transform: "scale(.94)", opacity: 1, offset: 0.82 },
			{ transform: "none", opacity: 1 },
		],
		{ duration: FLY_MS, easing: "cubic-bezier(.3,0,.1,1)", fill: "both" },
	);
	await flight.finished.catch(() => {});
	mark
		.animate(
			[
				{ opacity: 1, backgroundColor: "color-mix(in srgb, currentColor 30%, transparent)" },
				{ opacity: 1, backgroundColor: "transparent", offset: 0.5 },
				{ opacity: 0, transform: "scale(1.08)" },
			],
			{ duration: HOLD_MS * 1.6, easing: "ease-out", fill: "both" },
		)
		.finished.then(
			() => mark.remove(),
			() => mark.remove(),
		);
}

/** Thread `id`'s slot in the HUD, or its row in the list. */
export const placeOf = (id: string): Element | null =>
	document.querySelector(`[data-hud-session="${CSS.escape(id)}"],[data-threads-row="${CSS.escape(id)}"]`);
