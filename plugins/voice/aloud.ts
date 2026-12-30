// Says words aloud on the page, sentence by sentence, each asked for while the one before plays. While it speaks, and a
// moment after, the ear is deaf (`ear.ts`): Pi must not take orders, least of all a "confirm", from its own voice.
import { sound, tell, voice } from "./state.ts";

export type Spoken = { readonly rate: number; readonly audio: string };

/** The room goes on sounding for a moment. */
const ECHO_MS = 350;
/** The longest piece: a call carries about 15 seconds of sound. */
const PIECE = 180;
const BLOCK_MS = 64;
/** Played this much slower the voice is as much deeper; it is spoken as much faster (`mouth.ts`). */
const DEPTH = 0.92;
/** A breath between two sentences: short reports, not a stream. */
const BREATH_MS = 170;
const START_MS = 700;

let turn = 0;
let playing: AudioBufferSourceNode | undefined;
let context: AudioContext | undefined;

/** `text` in pieces to say, cut at sentences, a long one at a comma or a space. */
export function sentencesOf(text: string): readonly string[] {
	const plain = text
		.replace(/[*_`]+/g, "")
		.replace(/[#>[\]{}|]+/g, " ")
		.replace(/\s+/g, " ")
		.trim();
	const pieces: string[] = [];
	for (const sentence of plain.match(/.+?(?:[.!?…]+(?=\s|$)|$)/g) ?? []) {
		let rest = sentence.trim();
		while (rest.length > PIECE) {
			const comma = rest.lastIndexOf(", ", PIECE);
			const cut = comma > PIECE / 3 ? comma + 1 : Math.max(rest.lastIndexOf(" ", PIECE), PIECE / 3);
			pieces.push(rest.slice(0, cut).trim());
			rest = rest.slice(cut).trim();
		}
		if (rest !== "") pieces.push(rest);
	}
	return pieces;
}

/** Stops what is being said. */
export function hush(): void {
	turn++;
	playing?.stop();
	playing = undefined;
	if (voice().talking) tell({ talking: false, saying: undefined });
}

/** Says `text` in place of whatever is being said; `ask` gets a sentence's sound. */
export async function sayAloud(text: string, ask: (sentence: string) => Promise<Spoken>): Promise<void> {
	hush();
	const mine = turn;
	const pieces = sentencesOf(text);
	if (pieces.length === 0) return;
	tell({ talking: true });
	try {
		let next: Promise<Spoken> | undefined = ask(pieces[0] ?? "");
		for (const [at] of pieces.entries()) {
			const spoken = await next;
			if (mine !== turn || spoken === undefined) return;
			const after = pieces[at + 1];
			next = after === undefined ? undefined : ask(after);
			// Asked ahead, it may fail before anyone waits for it.
			next?.catch(() => {});
			if (at === 0) await click(true);
			if (mine !== turn) return;
			const ms = (1000 * (spoken.audio.length * 0.75)) / 2 / spoken.rate / DEPTH;
			tell({ saying: { at, ms, all: pieces } });
			await play(spoken);
			if (mine !== turn) return;
			if (after !== undefined) await new Promise((breath) => setTimeout(breath, BREATH_MS));
			if (mine !== turn) return;
		}
		await click(false);
		await new Promise((quiet) => setTimeout(quiet, ECHO_MS));
	} finally {
		if (mine === turn) tell({ talking: false, saying: undefined });
	}
}

/** The page's sound, running: a browser may hold it back until the person pressed something, and then nothing is said. */
async function running(): Promise<AudioContext> {
	context ??= new AudioContext();
	await Promise.race([context.resume(), new Promise((late) => setTimeout(late, START_MS))]);
	if (context.state !== "running") throw new Error("voice: the browser holds sound back");
	return context;
}

async function play({ rate, audio }: Spoken): Promise<void> {
	const context = await running();
	const bytes = Uint8Array.from(atob(audio), (sign) => sign.charCodeAt(0));
	const samples = Float32Array.from(new Int16Array(bytes.buffer), (sample) => sample / 0x8000);
	const buffer = context.createBuffer(1, samples.length, rate);
	buffer.copyToChannel(samples, 0);
	const source = context.createBufferSource();
	source.buffer = buffer;
	source.playbackRate.value = DEPTH;
	source.connect(line(context));
	const started = performance.now();
	const picture = setInterval(() => {
		const from = Math.floor(((performance.now() - started) / 1000) * rate * DEPTH);
		sound.draw(samples.subarray(from, from + 1024), rate * DEPTH);
	}, BLOCK_MS);
	playing = source;
	try {
		await new Promise<void>((done) => {
			source.onended = () => done();
			source.start();
		});
	} finally {
		clearInterval(picture);
		if (playing === source) playing = undefined;
	}
}

let first: AudioNode | undefined;

/** As over a comm link: no deep notes and no hiss, a little drive, one even loudness, and a trace of the room behind. */
function line(context: AudioContext): AudioNode {
	if (first !== undefined) return first;
	const deep = new BiquadFilterNode(context, { type: "highpass", frequency: 190 });
	const high = new BiquadFilterNode(context, { type: "lowpass", frequency: 5200 });
	const near = new BiquadFilterNode(context, { type: "peaking", frequency: 2100, gain: 4, Q: 0.9 });
	const drive = new WaveShaperNode(context, {
		curve: Float32Array.from({ length: 257 }, (_, at) => Math.tanh((1.8 * (at - 128)) / 128) / Math.tanh(1.8)),
		oversample: "2x",
	});
	const even = new DynamicsCompressorNode(context, { threshold: -24, ratio: 4, attack: 0.004, release: 0.12 });
	const behind = new DelayNode(context, { delayTime: 0.021 });
	const trace = new GainNode(context, { gain: 0.16 });
	const loud = new GainNode(context, { gain: 0.85 });
	deep.connect(high).connect(near).connect(drive).connect(loud);
	drive.connect(behind).connect(trace).connect(loud);
	loud.connect(even).connect(context.destination);
	first = deep;
	return first;
}

/** The link opens and closes with two short notes, up or down. The ear is deaf to them as to the words between. */
async function click(opens: boolean): Promise<void> {
	const context = await running();
	const now = context.currentTime;
	for (const [at, pitch] of (opens ? [880, 1320] : [1100, 740]).entries()) {
		const from = now + at * 0.055;
		const note = new OscillatorNode(context, { type: "triangle", frequency: pitch });
		const loud = new GainNode(context, { gain: 0 });
		loud.gain.setValueAtTime(0, from);
		loud.gain.linearRampToValueAtTime(0.07, from + 0.006);
		loud.gain.exponentialRampToValueAtTime(0.0005, from + 0.05);
		note.connect(loud).connect(line(context));
		note.start(from);
		note.stop(from + 0.06);
	}
	await new Promise((over) => setTimeout(over, 130));
}
