// What voice is at, for the parts of the page that show or steer it.
import type { RequestId } from "@earendil-works/pi-roam/v1";
import { useSyncExternalStore } from "react";
import type { HexStatus, MachineInfo, MouthStatus, SearchAnswer } from "./contract.ts";

export type Told = {
	readonly heard: string;
	readonly did: string;
	readonly good: boolean;
};

export type VoiceState = {
	readonly mic: "off" | "opening" | "on";
	readonly speaking: boolean;
	/** Recordings Hex works on. */
	readonly thinking: number;
	/** Always on: it goes on listening after each order, until it is switched off. */
	readonly stay: boolean;
	readonly told: Told | undefined;
	/** Why voice can't be used yet. */
	readonly setup: HexStatus | undefined;
	/** Where Pi runs, once setup asked. */
	readonly machine: MachineInfo | undefined;
	/** The request shown for a spoken yes. */
	readonly asked: RequestId | undefined;
	readonly help: boolean;
	/** What the web said last, while it shows. */
	readonly results: SearchAnswer["results"] | undefined;
	/** Everything said is written in the message box. */
	readonly dictating: boolean;
	/** The operator works on what was said (its words). */
	readonly working: string | undefined;
	/** What waits for a spoken confirm, by its name. */
	readonly pending: string | undefined;
	/** Pi speaks: the ear is deaf meanwhile. */
	readonly talking: boolean;
	/** The sentence it says now: which of `all`, and how long it takes. */
	readonly saying: { readonly at: number; readonly ms: number; readonly all: readonly string[] } | undefined;
	/** How its voice stands, once asked. */
	readonly mouth: MouthStatus["kind"] | undefined;
};

const START: VoiceState = {
	mic: "off",
	speaking: false,
	thinking: 0,
	stay: false,
	told: undefined,
	setup: undefined,
	machine: undefined,
	asked: undefined,
	help: false,
	results: undefined,
	dictating: false,
	working: undefined,
	pending: undefined,
	talking: false,
	saying: undefined,
	mouth: undefined,
};

let state = START;
const readers = new Set<() => void>();

export const voice = () => state;

export function tell(change: Partial<VoiceState>): void {
	state = { ...state, ...change };
	for (const changed of readers) changed();
}

export function useVoice(): VoiceState {
	return useSyncExternalStore(
		(changed) => {
			readers.add(changed);
			return () => readers.delete(changed);
		},
		() => state,
	);
}

const MET = "rwbg.voice.met";

/** Whether this browser was shown the setup, or found voice ready: it comes by itself only once. */
export function met(): boolean {
	try {
		return localStorage.getItem(MET) !== null;
	} catch {
		return true;
	}
}

export function setMet(): void {
	try {
		localStorage.setItem(MET, "");
	} catch {
		// Refused: `met` then says it was.
	}
}

/** The sound itself, apart from the state: it comes 15 times a second and only the picture reads it. */
type Listener = (block: Float32Array, rate?: number) => void;
const listeners = new Set<Listener>();
export const sound = {
	draw: (block: Float32Array, rate?: number): void => {
		for (const each of listeners) each(block, rate);
	},
	listen: (listener: Listener): (() => void) => {
		listeners.add(listener);
		return () => listeners.delete(listener);
	},
};

/** What the button and the key press: the page's one voice (`hold.tsx`). */
export const act = { press: (): void => {}, always: (): void => {} };

const KEPT = "rwbg.voice.always";

/** Whether always-on was left on in this tab: it outlives a reload, never the tab, so no new page opens a microphone. */
export function alwaysKept(): boolean {
	try {
		return sessionStorage.getItem(KEPT) !== null;
	} catch {
		return false;
	}
}

/** Switches always-on, and keeps that for this tab. */
export function setAlways(on: boolean): void {
	if (state.stay !== on) tell({ stay: on });
	try {
		if (on) sessionStorage.setItem(KEPT, "");
		else sessionStorage.removeItem(KEPT);
	} catch {
		// Refused: it holds until the next reload.
	}
}
