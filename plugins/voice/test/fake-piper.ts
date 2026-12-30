// Stands in for Piper: for each line a tone, a second for ten letters, and writes down what it was to say.
import { appendFileSync } from "node:fs";
import { createInterface } from "node:readline";

const RATE = 16_000;
for await (const line of createInterface({ input: process.stdin })) {
	const text = JSON.parse(line) as string;
	if (process.env.FAKE_PIPER_SAID) appendFileSync(process.env.FAKE_PIPER_SAID, `${text}\n`);
	const samples = new Int16Array(text === "" ? 0 : Math.min(3, text.length / 10) * RATE);
	for (let at = 0; at < samples.length; at++) samples[at] = 9000 * Math.sin((2 * Math.PI * 300 * at) / RATE);
	const head = Buffer.alloc(8);
	head.writeUInt32LE(RATE, 0);
	head.writeUInt32LE(samples.byteLength, 4);
	process.stdout.write(Buffer.concat([head, Buffer.from(samples.buffer)]));
}
