// The voice as a signal band, after the hacking panel of Deus Ex: Mankind Divided: a column for each block of sound, its
// pitches from the middle outwards, the newest at the right.
import { RATE } from "./contract.ts";

/** The middle of each band drawn: where speech is, evenly to the ear. */
export const BANDS: readonly number[] = Array.from({ length: 12 }, (_, at) => 110 * 1.36 ** at);

/** How strong each of `BANDS` is in `block`, 0 to 1 (Goertzel's filter: a few bands need no whole transform). */
export function bandsOf(block: Float32Array, rate: number = RATE): readonly number[] {
	return BANDS.map((pitch) => {
		const turn = 2 * Math.cos((2 * Math.PI * pitch) / rate);
		let before = 0;
		let last = 0;
		for (const sample of block) [before, last] = [last, sample + turn * last - before];
		const power = before * before + last * last - turn * before * last;
		const strength = (2 * Math.sqrt(Math.max(0, power))) / block.length;
		// Quiet pitches count too: the ear hears ratios.
		return Math.min(1, Math.max(0, 1 + Math.log10(strength * 6 + 1e-6) / 1.9));
	});
}
