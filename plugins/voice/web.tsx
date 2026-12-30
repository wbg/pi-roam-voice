import { IconButton } from "@earendil-works/elanor-react";
import { defineFacet, Translations } from "@earendil-works/pi-roam/v1";
import { command, pageHold, useCommandKeys, useMessages } from "@earendil-works/pi-roam/v1/web";
import { TitleBarItem } from "@earendil-works/pi-roam/v1/web/chrome";
import { type ComposerButtonProps, composerPart } from "@earendil-works/pi-roam/v1/web/transcript";
import { useEffect, useRef } from "react";
import { addBox } from "./box.ts";
import { Talk, VoiceHold } from "./hold.tsx";
import { messages } from "./messages.ts";
import { voicePlugin } from "./plugin.ts";
import { act, useVoice } from "./state.ts";
import styles from "./voice.module.css";

export default defineFacet((_host, self) => {
	pageHold(self, VoiceHold);
	pageHold(self, Microphone);
	command(self, Talk);
	composerPart(self, { slot: "controls", part: voicePlugin.id("box"), component: BoxOfVoice });
	self.contribute(Translations, messages.translations);
});

/** Shows nothing: through it voice knows the message box it stands in. */
function BoxOfVoice({ insert }: ComposerButtonProps) {
	const place = useRef<HTMLSpanElement>(null);
	const latest = useRef(insert);
	useEffect(() => {
		latest.current = insert;
	});
	useEffect(() => addBox({ insert: (text) => latest.current(text), element: () => place.current }), []);
	return <span hidden ref={place} />;
}

/** The microphone in the window's title bar, on every page: what it hears steers all of Pi, not one message box. */
function Microphone() {
	const { t } = useMessages(messages);
	const { mic, stay } = useVoice();
	const keys = useCommandKeys(Talk);
	const label = t(mic === "off" ? "talk" : "end");
	return (
		<>
			<TitleBarItem>
				<IconButton
					aria-label={label}
					aria-pressed={mic !== "off"}
					data-voice-button=""
					hierarchy="tertiary"
					onClick={() => act.press()}
					title={keys === null ? label : `${label} (${keys})`}
				>
					<WaveIcon />
				</IconButton>
			</TitleBarItem>
			<TitleBarItem>
				<IconButton
					aria-label={t("always")}
					aria-pressed={stay}
					className={styles.always}
					data-voice-always=""
					hierarchy="tertiary"
					onClick={() => act.always()}
					title={t(stay ? "alwaysOff" : "always")}
				>
					<AlwaysIcon />
				</IconButton>
			</TitleBarItem>
		</>
	);
}

function WaveIcon() {
	return (
		<svg aria-hidden="true" fill="currentColor" height="20" viewBox="0 0 20 20" width="20">
			<path d="M3 8h2v4H3zM6 5h2v10H6zM9 2h2v16H9zM12 6h2v8h-2zM15 8h2v4h-2z" />
		</svg>
	);
}

/** The voice in a ring that closes on itself. */
function AlwaysIcon() {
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
			<path d="M16.5 6.5A7.5 7.5 0 1 0 17.5 10M17.5 3v4h-4M7 9v2M10 7v6M13 9v2" />
		</svg>
	);
}
