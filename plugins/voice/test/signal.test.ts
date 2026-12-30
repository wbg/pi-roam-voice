import assert from "node:assert/strict";
import { it } from "node:test";
import { RATE } from "../contract.ts";
import { BANDS, bandsOf } from "../signal.ts";

const tone = (pitch: number, loud: number) =>
	Float32Array.from({ length: 1024 }, (_, at) => loud * Math.sin((2 * Math.PI * pitch * at) / RATE));

it("shows a tone in its own band, and silence in none", () => {
	for (const at of [2, 6, 10]) {
		const bands = bandsOf(tone(BANDS[at] ?? 0, 0.2));
		assert.equal(bands.indexOf(Math.max(...bands)), at);
	}
	assert.deepEqual(new Set(bandsOf(new Float32Array(1024))), new Set([0]));
});
