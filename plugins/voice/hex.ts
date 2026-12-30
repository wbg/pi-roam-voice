// Hex as this server's child, by the protocol of its TypeScript SDK (`hex service --embedded`, API 2; MIT,
// github.com/anomalyco/hex/tree/dev/sdk/typescript): it says where it listens in its first line, takes WAV over
// loopback with that line's token, and ends once its stdin closes. It runs only around use, as its model holds memory.
import { type ChildProcessByStdio, execFile, spawn } from "node:child_process";
import type { Socket } from "node:net";
import type { Readable, Writable } from "node:stream";
import { RATE } from "./contract.ts";
import { placesOf } from "./systems.ts";

export type Status = {
	readonly kind: "missing" | "other" | "no-model" | "downloading" | "ready" | "failed";
	readonly percent: number;
	/** The last try to fetch the model failed. */
	readonly again?: boolean;
};

/** Hex's own first choice for English: NVIDIA's Parakeet, 731 MB. */
const MODEL = "parakeet_unified_en";
const LANGUAGE = "en";
const START_MS = 10_000;
/** How long Hex stays loaded after its last use. */
const IDLE_MS = 5 * 60_000;

type Service = {
	readonly url: string;
	readonly token: string;
	readonly child: ChildProcessByStdio<Writable, Readable, null>;
};

/** Nothing of that name is here, or (`other`) what is, is something else. */
class NotHex extends Error {
	readonly other: boolean;
	constructor(other: boolean) {
		super("voice: this is not Hex");
		this.other = other;
	}
}

export class Hex {
	readonly #command: readonly string[] | undefined;
	readonly #idleMs: number;
	#service: Promise<Service> | undefined;
	#loaded: Promise<void> | undefined;
	#percent: number | undefined;
	#again = false;
	#idle: ReturnType<typeof setTimeout> | undefined;
	#busy = 0;
	/** One at a time: Hex refuses a second transcription while it works on one. */
	#queue: Promise<unknown> = Promise.resolve();

	constructor(command: readonly string[] | undefined = commandOf(process.env), idleMs = IDLE_MS) {
		this.#command = command;
		this.#idleMs = idleMs;
	}

	async status(): Promise<Status> {
		if (this.#percent !== undefined) return { kind: "downloading", percent: this.#percent };
		try {
			return await this.#using(async () => {
				if (await this.#installed()) return { kind: "ready", percent: 0 };
				return { kind: "no-model", percent: 0, ...(this.#again ? { again: true } : {}) };
			});
		} catch (error) {
			if (!(error instanceof NotHex)) return { kind: "failed", percent: 0 };
			return { kind: error.other ? "other" : "missing", percent: 0 };
		}
	}

	/** Starts Hex and loads its model, where that is on disk; never downloads. */
	async wake(): Promise<Status> {
		const status = await this.status();
		if (status.kind === "ready") void this.#load().catch(() => {});
		return status;
	}

	async download(): Promise<Status> {
		const status = await this.status();
		if (status.kind !== "no-model") return status;
		this.#percent = 0;
		this.#again = false;
		void this.#load()
			.catch(() => {
				this.#again = true;
			})
			.finally(() => {
				this.#percent = undefined;
			});
		return { kind: "downloading", percent: 0 };
	}

	/** What is said in `samples` (16-bit little-endian, mono, `RATE`). */
	transcribe(samples: Buffer): Promise<string> {
		const run = this.#queue.then(() =>
			this.#using(async () => {
				if (this.#percent !== undefined || !(await this.#installed()))
					throw new Error("voice: no speech model yet");
				await this.#load();
				const answer = await this.#ask(`/transcriptions?model=${MODEL}&language=${LANGUAGE}`, {
					method: "POST",
					headers: { "content-type": "audio/wav" },
					body: new Uint8Array(wav(samples)),
				});
				const { transcript } = (await answer.json()) as { readonly transcript?: unknown };
				if (typeof transcript !== "string") throw new Error("voice: Hex gave no transcript");
				return transcript.trim();
			}),
		);
		this.#queue = run.catch(() => {});
		return run;
	}

	/** Ends Hex, by closing the pipe its life hangs on. */
	async stop(): Promise<void> {
		clearTimeout(this.#idle);
		const service = await this.#service?.catch(() => undefined);
		this.#service = undefined;
		this.#loaded = undefined;
		if (service === undefined || service.child.exitCode !== null) return;
		await new Promise<void>((done) => {
			const kill = setTimeout(() => service.child.kill("SIGKILL"), 5000);
			service.child.once("exit", () => {
				clearTimeout(kill);
				done();
			});
			service.child.stdin.end();
		});
	}

	async #using<T>(work: () => Promise<T>): Promise<T> {
		clearTimeout(this.#idle);
		this.#busy++;
		try {
			return await work();
		} finally {
			if (--this.#busy === 0) {
				this.#idle = setTimeout(() => void this.stop(), this.#idleMs);
				this.#idle.unref();
			}
		}
	}

	async #installed(): Promise<boolean> {
		const models = (await (await this.#ask(`/models?language=${LANGUAGE}`)).json()) as readonly {
			readonly id: string;
			readonly installed: boolean;
		}[];
		return models.some(({ id, installed }) => id === MODEL && installed);
	}

	/** Has Hex fetch (where missing), check and load the model; its progress comes as server-sent events. */
	#load(): Promise<void> {
		this.#loaded ??= this.#using(async () => {
			const answer = await this.#ask(`/models/${MODEL}/prepare?language=${LANGUAGE}`, { method: "POST" });
			let rest = "";
			let done = false;
			for await (const chunk of answer.body?.pipeThrough(new TextDecoderStream()) ?? []) {
				const lines = (rest + chunk).split("\n");
				rest = lines.pop() ?? "";
				for (const line of lines) {
					if (!line.startsWith("data:")) continue;
					const event = JSON.parse(line.slice(5)) as Record<string, unknown>;
					if (event.type === "error") throw new Error("voice: Hex could not load its model");
					if (event.type === "ok") done = true;
					const [got, all] = [event.downloadedBytes, event.totalBytes];
					if (this.#percent !== undefined && typeof got === "number" && typeof all === "number" && all > 0)
						this.#percent = Math.min(99, Math.floor((100 * got) / all));
				}
			}
			if (!done) throw new Error("voice: Hex stopped while it loaded its model");
		}).catch((error: unknown) => {
			this.#loaded = undefined;
			throw error;
		});
		return this.#loaded;
	}

	async #ask(path: string, init: RequestInit = {}): Promise<Response> {
		this.#service ??= this.#start().catch((error: unknown) => {
			this.#service = undefined;
			throw error;
		});
		const { url, token } = await this.#service;
		const headers = { ...(init.headers as Record<string, string>), authorization: `Bearer ${token}` };
		const answer = await fetch(`${url}${path}`, { ...init, headers });
		if (!answer.ok) throw new Error(`voice: Hex answered ${answer.status}`);
		return answer;
	}

	/** Starts the first Hex there is: another program is called `hex` too, a hex dump, and may come first. */
	async #start(): Promise<Service> {
		const commands =
			this.#command === undefined
				? (await placesOf("hex")).map((file) => [file, "service", "--embedded"])
				: [this.#command];
		let other = false;
		for (const command of commands)
			try {
				return await this.#run(command);
			} catch (error) {
				if (!(error instanceof NotHex)) throw error;
				if (error.other && (await isHex(command[0] ?? ""))) throw new Error("voice: Hex does not start");
				other ||= error.other;
			}
		throw new NotHex(other);
	}

	#run([file = "", ...args]: readonly string[]): Promise<Service> {
		return new Promise((resolve, reject) => {
			// Its log goes nowhere: with a pipe there, a Hex whose Pi was killed hangs on its last line and never ends (3.9.1).
			const child = spawn(file, args, { stdio: ["pipe", "pipe", "ignore"] });
			const no = (other = true) => {
				child.kill();
				reject(new NotHex(other));
			};
			const late = setTimeout(no, START_MS, true);
			let said = "";
			// Pi ending never waits for Hex: Hex follows it, as its input closes with this process.
			child.unref();
			for (const pipe of [child.stdin, child.stdout]) (pipe as Socket).unref();
			child.stdin.on("error", () => {});
			child.once("error", () => no(false));
			child.once("exit", () => {
				clearTimeout(late);
				no();
				this.#service = undefined;
				this.#loaded = undefined;
			});
			child.stdout.on("data", (chunk: Buffer) => {
				if (said.includes("\n")) return;
				said += chunk.toString();
				if (!said.includes("\n") && said.length < 16_384) return;
				clearTimeout(late);
				const found = endpointOf(said.split("\n")[0] ?? "");
				if (found === undefined) no();
				else resolve({ ...found, child });
			});
		});
	}
}

/** Whether `file`, which did not start as it should, is Hex all the same: its help speaks of dictation. */
const isHex = (file: string): Promise<boolean> =>
	new Promise((resolve) =>
		execFile(file, ["--help"], { timeout: 5000 }, (_error, out) => resolve(/dictation/i.test(String(out)))),
	);

/** Hex's first line: where it listens. Only this machine's own address counts. */
export function endpointOf(line: string): { readonly url: string; readonly token: string } | undefined {
	try {
		const { type, url, token, apiVersion } = JSON.parse(line) as Record<string, unknown>;
		if (type !== "ready" || apiVersion !== "2" || typeof url !== "string" || typeof token !== "string") return;
		const { protocol, hostname, origin } = new URL(url);
		return protocol === "http:" && hostname === "127.0.0.1" ? { url: origin, token } : undefined;
	} catch {
		return undefined;
	}
}

/** `RWBG_VOICE_HEX`: another command to run, as a JSON list (a test's, a Hex that is not on the path). */
function commandOf(env: NodeJS.ProcessEnv): readonly string[] | undefined {
	const own = env.RWBG_VOICE_HEX;
	return own === undefined ? undefined : (JSON.parse(own) as string[]);
}

export function wav(samples: Buffer): Buffer {
	const head = Buffer.alloc(44);
	head.write("RIFF", 0);
	head.writeUInt32LE(36 + samples.length, 4);
	head.write("WAVEfmt ", 8);
	head.writeUInt32LE(16, 16);
	head.writeUInt16LE(1, 20);
	head.writeUInt16LE(1, 22);
	head.writeUInt32LE(RATE, 24);
	head.writeUInt32LE(RATE * 2, 28);
	head.writeUInt16LE(2, 32);
	head.writeUInt16LE(16, 34);
	head.write("data", 36);
	head.writeUInt32LE(samples.length, 40);
	return Buffer.concat([head, samples]);
}
