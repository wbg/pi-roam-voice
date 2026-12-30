import assert from "node:assert/strict";
import { it } from "node:test";
import { Endpoint } from "../endpoint.ts";

const BLOCK = 64;
/** Pushes `seconds` of loudness `rms`: after how many of them the speech was over, if it was. */
function hear(endpoint: Endpoint, rms: number, seconds: number): number | undefined {
	for (let ms = 0; ms < seconds * 1000; ms += BLOCK) if (endpoint.push(rms, BLOCK)) return ms / 1000;
	return undefined;
}

it("ends after a pause, not at a breath", () => {
	const endpoint = new Endpoint();
	assert.equal(hear(endpoint, 0.002, 1), undefined);
	assert.equal(hear(endpoint, 0.08, 1), undefined);
	assert.equal(hear(endpoint, 0.002, 0.5), undefined);
	assert.equal(hear(endpoint, 0.08, 1), undefined);
	assert.ok((hear(endpoint, 0.002, 2) ?? 0) >= 0.8);
	assert.equal(endpoint.speaking, false);
});

it("takes neither a click nor a fan for speech", () => {
	const endpoint = new Endpoint();
	hear(endpoint, 0.015, 3);
	assert.equal(endpoint.speaking, false);
	endpoint.push(0.3, BLOCK);
	assert.equal(hear(endpoint, 0.015, 3), undefined);
	hear(endpoint, 0.1, 0.5);
	assert.equal(endpoint.speaking, true);
	assert.ok(hear(endpoint, 0.015, 2) !== undefined);
});
