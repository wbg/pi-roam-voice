import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { it } from "node:test";
import { fileURLToPath } from "node:url";
import { sentencesOf } from "../aloud.ts";
import { Mouth } from "../mouth.ts";

const FAKE = JSON.stringify([process.execPath, fileURLToPath(new URL("./fake-piper.ts", import.meta.url))]);

it("says one sentence after the other", async () => {
	const mouth = new Mouth({ ...process.env, RWBG_VOICE_PIPER: FAKE });
	try {
		const [one, two] = await Promise.all([mouth.say("Ten signs."), mouth.say("Twenty signs in all.")]);
		assert.deepEqual([one.rate, one.samples.length], [16_000, 32_000]);
		assert.equal(two.samples.length, 64_000);
	} finally {
		mouth.stop();
	}
});

it("goes on after a speaker that failed", async () => {
	const mouth = new Mouth({ ...process.env, RWBG_VOICE_PIPER: '["/nowhere/piper"]' });
	await assert.rejects(mouth.say("One."), /Piper ended/);
	await assert.rejects(mouth.say("Two."), /Piper ended/);
});

it("has no voice before one is fetched", async () => {
	const env = { ...process.env, XDG_DATA_HOME: mkdtempSync(join(tmpdir(), "voice-")) };
	const mouth = new Mouth({ ...env, RWBG_VOICE_PIPER: undefined });
	assert.match((await mouth.status()).kind, /^(absent|no-uv)$/);
	await assert.rejects(mouth.say("Hello."), /no voice yet/);
});

it("cuts what is said at sentences, a long one at a comma", () => {
	assert.deepEqual(sentencesOf("Two threads are **working**. Scout is done!"), [
		"Two threads are working.",
		"Scout is done!",
	]);
	assert.deepEqual(sentencesOf("Version 1.12 is out"), ["Version 1.12 is out"]);
	assert.deepEqual(sentencesOf(" `` "), []);
	const long = `${"word ".repeat(30)}end, ${"more ".repeat(30)}end.`;
	const pieces = sentencesOf(long);
	assert.ok(pieces.length === 2 && pieces.every(({ length }) => length <= 181));
	assert.equal(pieces.join(" "), long);
	assert.ok(sentencesOf("x".repeat(1000)).every(({ length }) => length <= 180));
});
