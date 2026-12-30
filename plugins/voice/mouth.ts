// Pi's voice: Piper (github.com/OHF-Voice/piper1-gpl), run on this machine beside the server. It lives in a folder of
// its own, fetched once a person asks for it: a Python environment made by uv, and one voice in the public domain.
// Like Hex it runs only around use, and ends with this process.
import { type ChildProcessByStdio, execFile, spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { mkdir, rename, writeFile } from "node:fs/promises";
import type { Socket } from "node:net";
import { homedir } from "node:os";
import { join } from "node:path";
import type { Readable, Writable } from "node:stream";
import { promisify } from "node:util";
import { placesOf } from "./systems.ts";

const run = promisify(execFile);
const PIPER = "piper-tts==1.9.3";
const VOICE = "https://huggingface.co/rhasspy/piper-voices/resolve/main/en/en_US/joe/medium/en_US-joe-medium.onnx";
/** What the voice's two files have to be: their address could change what it gives. */
const SUMS = {
	"voice.onnx": "abf4b998e34045cbd00eaf050de2de620f81ded6eb8b85a24b022a1c2b3f08d2",
	"voice.onnx.json": "9b91a652090ffa8a49e36569afa9acc8ead2b3a22a950e8e6ca11914f3e85d56",
} as const;
const IDLE_MS = 5 * 60_000;
const LONGEST_MS = 20_000;

/** A line of JSON in, its sound out: the rate and the length in bytes, then 16-bit samples. No bytes: it failed. */
const SPEAKER = `
import json, struct, sys
from piper_tts import PiperVoice
from piper_tts.config import SynthesisConfig
# Even and brisk: little is left to chance in pitch and in how long a sound is. The page plays it slower, so deeper.
calm = SynthesisConfig(length_scale=0.85, noise_scale=0.42, noise_w_scale=0.45)
voice = PiperVoice.load(sys.argv[1])
out = sys.stdout.buffer
for line in sys.stdin:
    try:
        sound = b"".join(part.audio_int16_bytes for part in voice.synthesize(json.loads(line), syn_config=calm))
    except Exception:
        sound = b""
    out.write(struct.pack("<II", voice.config.sample_rate, len(sound)) + sound)
    out.flush()
`;

export type MouthStatus = { readonly kind: "no-uv" | "absent" | "fetching" | "ready" | "failed" };
export type Sound = { readonly rate: number; readonly samples: Buffer };

type Speaker = ChildProcessByStdio<Writable, Readable, null>;

export class Mouth {
	readonly #folder: string;
	readonly #own: readonly string[] | undefined;
	#fetching = false;
	#failed = false;
	#speaker: Speaker | undefined;
	#idle: ReturnType<typeof setTimeout> | undefined;
	/** One sentence at a time: the answers come in the order of the lines. */
	#queue: Promise<unknown> = Promise.resolve();

	/** `RWBG_VOICE_PIPER`: another speaker to run, as a JSON list, or `none`: no voice, whatever is there (a test's). */
	constructor(env: NodeJS.ProcessEnv = process.env) {
		const { RWBG_VOICE_PIPER: own, XDG_DATA_HOME: data = join(homedir(), ".local/share") } = env;
		this.#folder = join(data, own === "none" ? "rwbg-voice-none" : "rwbg-voice");
		this.#own = own === undefined || own === "none" ? undefined : JSON.parse(own);
	}

	async status(): Promise<MouthStatus> {
		if (this.#fetching) return { kind: "fetching" };
		if (this.#own !== undefined || existsSync(join(this.#folder, "ready"))) return { kind: "ready" };
		if (this.#failed) return { kind: "failed" };
		return { kind: (await placesOf("uv")).length > 0 ? "absent" : "no-uv" };
	}

	/** Fetches Piper and the voice, about 250 MB on disk. */
	async fetch(): Promise<MouthStatus> {
		this.#failed = false;
		const status = await this.status();
		if (status.kind !== "absent") return status;
		this.#fetching = true;
		void this.#install()
			.catch(() => {
				this.#failed = true;
			})
			.finally(() => {
				this.#fetching = false;
			});
		return { kind: "fetching" };
	}

	async #install(): Promise<void> {
		await mkdir(this.#folder, { recursive: true });
		const python = join(this.#folder, "env");
		const [uv] = await placesOf("uv");
		if (uv === undefined) throw new Error("voice: uv is gone");
		await run(uv, ["venv", "--quiet", "--allow-existing", "--python", "3.12", python]);
		await run(uv, ["pip", "install", "--quiet", "--python", join(python, "bin/python"), PIPER]);
		for (const [name, sum] of Object.entries(SUMS)) {
			const answer = await fetch(name.endsWith(".json") ? `${VOICE}.json` : VOICE);
			if (!answer.ok) throw new Error(`voice: the voice could not be fetched (${answer.status})`);
			const bytes = Buffer.from(await answer.arrayBuffer());
			if (createHash("sha256").update(bytes).digest("hex") !== sum) throw new Error("voice: not the voice expected");
			await writeFile(join(this.#folder, `${name}.part`), bytes);
			await rename(join(this.#folder, `${name}.part`), join(this.#folder, name));
		}
		// Written last: without it what is there is half of it.
		await writeFile(join(this.#folder, "ready"), PIPER);
	}

	say(text: string): Promise<Sound> {
		const spoken = this.#queue.then(() => this.#say(text));
		this.#queue = spoken.catch(() => {});
		return spoken;
	}

	async #say(text: string): Promise<Sound> {
		if ((await this.status()).kind !== "ready") throw new Error("voice: Pi has no voice yet");
		clearTimeout(this.#idle);
		this.#speaker ??= this.#start();
		const speaker = this.#speaker;
		try {
			return await new Promise<Sound>((resolve, reject) => {
				let got = Buffer.alloc(0);
				const end = (settle: () => void) => {
					clearTimeout(late);
					speaker.stdout.off("data", take);
					speaker.off("exit", gone);
					settle();
				};
				const gone = () => end(() => reject(new Error("voice: Piper ended")));
				const late = setTimeout(() => {
					speaker.kill();
					gone();
				}, LONGEST_MS);
				const take = (chunk: Buffer) => {
					got = Buffer.concat([got, chunk]);
					if (got.length < 8) return;
					const [rate, length] = [got.readUInt32LE(0), got.readUInt32LE(4)];
					if (got.length < 8 + length) return;
					end(() =>
						length === 0
							? reject(new Error("voice: Piper could not say this"))
							: resolve({ rate, samples: got.subarray(8, 8 + length) }),
					);
				};
				speaker.stdout.on("data", take);
				speaker.once("exit", gone);
				speaker.stdin.write(`${JSON.stringify(text)}\n`);
			});
		} finally {
			this.#idle = setTimeout(() => this.stop(), IDLE_MS);
			this.#idle.unref();
		}
	}

	stop(): void {
		clearTimeout(this.#idle);
		this.#speaker?.stdin.end();
		this.#speaker = undefined;
	}

	#start(): Speaker {
		const [file = "", ...args] = this.#own ?? [
			join(this.#folder, "env/bin/python"),
			"-c",
			SPEAKER,
			join(this.#folder, "voice.onnx"),
		];
		const speaker = spawn(file, args, { stdio: ["pipe", "pipe", "ignore"] });
		speaker.unref();
		for (const pipe of [speaker.stdin, speaker.stdout]) (pipe as Socket).unref();
		speaker.stdin.on("error", () => {});
		const gone = () => {
			if (this.#speaker === speaker) this.#speaker = undefined;
		};
		speaker.once("exit", gone);
		// No such program: it never exits, so whoever waits for it is told here.
		speaker.once("error", () => {
			gone();
			speaker.emit("exit", null, null);
		});
		return speaker;
	}
}
