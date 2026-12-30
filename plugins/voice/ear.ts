// The microphone, cut into what a person says. It is open only from `open` to `close`; the browser shows its own sign
// meanwhile.
import { LONGEST_MS, RATE } from "./contract.ts";
import { Endpoint } from "./endpoint.ts";

/** What of the quiet before speech is kept: the first sound of a word comes before it is loud. */
const BEFORE_MS = 400;
/** Nothing said for this long: the person changed their mind. */
const SILENCE_MS = 8000;

const BLOCK = 1024;

export type Heard = { readonly samples: Int16Array; readonly startedAt: number };

export type EarEvents = {
	/** Each block of sound, about 15 a second. */
	readonly onSound: (block: Float32Array, speaking: boolean) => void;
	readonly onHeard: (heard: Heard) => void;
	readonly onSilence: () => void;
	/** Whether what comes now is Pi's own voice. */
	readonly deaf: () => boolean;
	/** The microphone went away: unplugged, or taken back in the browser. */
	readonly onLost: () => void;
};

export class Ear {
	readonly #events: EarEvents;
	readonly #endpoint = new Endpoint();
	#blocks: Float32Array[] = [];
	#startedAt = performance.now();
	#silentMs = 0;
	#end: (() => void) | undefined;
	/** Held on to: a node nothing refers to is collected while it still hears, and the rest is silence. */
	#nodes: readonly AudioNode[] = [];
	#closed = false;
	/** While the person holds the key only letting go ends what they say. */
	held = false;

	constructor(events: EarEvents) {
		this.#events = events;
	}

	/** Asks for the microphone; rejects where the person or the browser says no. */
	async open(): Promise<void> {
		const stream = await navigator.mediaDevices.getUserMedia({
			audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true, autoGainControl: true },
		});
		const context = new AudioContext({ sampleRate: RATE });
		this.#end = () => {
			for (const track of stream.getTracks()) track.stop();
			void context.close();
		};
		for (const track of stream.getTracks()) track.onended = () => this.#closed || this.#events.onLost();
		if (this.#closed) {
			this.#end();
			return;
		}
		// An AudioWorklet would need a script file of its own, which the page's security policy gives a plugin no way to
		// load. This older node needs none; it runs only while it leads to an output, where it plays silence.
		const tap = context.createScriptProcessor(BLOCK, 1, 1);
		tap.onaudioprocess = ({ inputBuffer }) => this.#take(inputBuffer.getChannelData(0).slice());
		const source = context.createMediaStreamSource(stream);
		source.connect(tap).connect(context.destination);
		this.#nodes = [source, tap];
		await context.resume();
		this.#startedAt = performance.now();
	}

	/** Ends what is being said now, as if the person had paused. */
	finish(): void {
		if (this.#endpoint.speaking || this.held) this.#give();
		else this.#events.onSilence();
	}

	close(): void {
		this.#closed = true;
		this.#end?.();
		this.#end = undefined;
		for (const node of this.#nodes) node.disconnect();
		this.#nodes = [];
	}

	#take(block: Float32Array): void {
		if (this.#closed) return;
		if (this.#events.deaf()) {
			this.#blocks = [];
			this.#endpoint.reset();
			this.#startedAt = performance.now();
			return;
		}
		const ms = (1000 * block.length) / RATE;
		const rms = Math.sqrt(block.reduce((sum, sample) => sum + sample * sample, 0) / block.length);
		const over = this.#endpoint.push(rms, ms);
		const { speaking } = this.#endpoint;
		this.#events.onSound(block, speaking);
		this.#blocks.push(block);
		if (this.held) {
			if (this.#blocks.length * ms > LONGEST_MS) this.#give();
			return;
		}
		if (over || this.#blocks.length * ms > LONGEST_MS) {
			this.#give();
			return;
		}
		if (speaking) {
			this.#silentMs = 0;
			return;
		}
		while (this.#blocks.length * ms > BEFORE_MS) {
			this.#blocks.shift();
			this.#startedAt = performance.now() - BEFORE_MS;
		}
		this.#silentMs += ms;
		if (this.#silentMs < SILENCE_MS) return;
		this.#silentMs = 0;
		this.#events.onSilence();
	}

	#give(): void {
		const samples = new Int16Array(this.#blocks.reduce((sum, { length }) => sum + length, 0));
		let at = 0;
		for (const block of this.#blocks)
			for (const sample of block) samples[at++] = Math.max(-1, Math.min(1, sample)) * 0x7fff;
		const startedAt = this.#startedAt;
		this.#blocks = [];
		this.#silentMs = 0;
		this.#startedAt = performance.now();
		this.#endpoint.reset();
		this.#events.onHeard({ samples, startedAt });
	}
}

/** `samples` in pieces a call can carry, as base64. */
export function piecesOf(samples: Int16Array): readonly string[] {
	const size = 48_000;
	const pieces: string[] = [];
	for (let from = 0; from < samples.length || from === 0; from += size) {
		const part = samples.subarray(from, from + size);
		const bytes = new Uint8Array(part.buffer, part.byteOffset, part.byteLength);
		let text = "";
		for (let at = 0; at < bytes.length; at += 8192) text += String.fromCharCode(...bytes.subarray(at, at + 8192));
		pieces.push(btoa(text));
	}
	return pieces;
}
