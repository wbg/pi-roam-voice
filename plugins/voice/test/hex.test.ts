import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { it } from "node:test";
import { fileURLToPath } from "node:url";
import { endpointOf, Hex, wav } from "../hex.ts";

const FAKE = [process.execPath, fileURLToPath(new URL("./fake-hex.ts", import.meta.url))];
const SAYS = join(mkdtempSync(join(tmpdir(), "voice-")), "says");
const wait = (ms: number) => new Promise((done) => setTimeout(done, ms));

it("hears one recording after the other", async () => {
	writeFileSync(SAYS, "Open slot 3\n Send it. \n");
	process.env.FAKE_HEX_SAYS = SAYS;
	const hex = new Hex(FAKE);
	try {
		assert.equal((await hex.wake()).kind, "ready");
		assert.deepEqual(await Promise.all([hex.transcribe(Buffer.alloc(320)), hex.transcribe(Buffer.alloc(320))]), [
			"Open slot 3",
			"Send it.",
		]);
	} finally {
		await hex.stop();
	}
});

it("fetches the model only when asked to", async () => {
	process.env.FAKE_HEX_MODEL = "no";
	const hex = new Hex(FAKE);
	try {
		assert.equal((await hex.wake()).kind, "no-model");
		await assert.rejects(hex.transcribe(Buffer.alloc(320)), /no speech model/);
		assert.equal((await hex.download()).kind, "downloading");
		await wait(250);
		assert.deepEqual(await hex.status(), { kind: "downloading", percent: 40 });
		await wait(400);
		assert.equal((await hex.status()).kind, "ready");
	} finally {
		delete process.env.FAKE_HEX_MODEL;
		await hex.stop();
	}
});

it("ends Hex once it goes unused, and starts it again", async () => {
	writeFileSync(SAYS, "One\n");
	const hex = new Hex(FAKE, 100);
	try {
		assert.equal(await hex.transcribe(Buffer.alloc(320)), "One");
		await wait(700);
		// A new process: it starts its lines over.
		assert.equal(await hex.transcribe(Buffer.alloc(320)), "One");
	} finally {
		await hex.stop();
	}
});

it("tells Hex from nothing and from the hex dump of that name", async () => {
	assert.equal((await new Hex(["/nowhere/hex"]).status()).kind, "missing");
	assert.equal((await new Hex([process.execPath, "-e", "console.log('0000 7f45')"]).status()).kind, "other");
	assert.equal(endpointOf('{"type":"ready","apiVersion":"2","url":"http://example.com:1","token":"t"}'), undefined);
});

it("writes WAV", () => {
	const file = wav(Buffer.alloc(32));
	assert.equal(file.length, 76);
	assert.equal(file.toString("latin1", 0, 4) + file.toString("latin1", 8, 12), "RIFFWAVE");
	assert.equal(file.readUInt32LE(24), 16_000);
});

it("says when the model could not be fetched, and tries again", async () => {
	process.env.FAKE_HEX_MODEL = "no";
	process.env.FAKE_HEX_BREAKS = "once";
	const hex = new Hex(FAKE);
	try {
		assert.equal((await hex.download()).kind, "downloading");
		await wait(700);
		assert.deepEqual(await hex.status(), { kind: "no-model", percent: 0, again: true });
		await hex.download();
		await wait(700);
		assert.deepEqual(await hex.status(), { kind: "ready", percent: 0 });
	} finally {
		delete process.env.FAKE_HEX_MODEL;
		delete process.env.FAKE_HEX_BREAKS;
		await hex.stop();
	}
});
