// When a person began and ended speaking, from how loud each block of sound is. The room's own noise is learned from its
// quietest moments, so a fan is no speech and a soft voice in a silent room is.

/** Quiet this long after speech ends it: a pause for breath is shorter. */
export const PAUSE_MS = 900;
/** Sound this long is speech: a key press is shorter. */
const SPEECH_MS = 130;
const FAINTEST = 0.006;

export class Endpoint {
	#floor = 0.02;
	#loud = 0;
	#quiet = 0;
	#speaking = false;

	get speaking(): boolean {
		return this.#speaking;
	}

	/** Takes a block of `ms` with loudness `rms` (0 to 1): whether the person just finished. */
	push(rms: number, ms: number): boolean {
		const loud = rms > Math.max(FAINTEST, this.#floor * 2.5);
		// Down at once, up slowly: speech itself hardly lifts it.
		this.#floor = rms < this.#floor ? rms : this.#floor * 1.004;
		if (loud) {
			this.#loud += ms;
			this.#quiet = 0;
			if (this.#loud >= SPEECH_MS) this.#speaking = true;
			return false;
		}
		this.#quiet += ms;
		if (!this.#speaking) this.#loud = 0;
		if (!this.#speaking || this.#quiet < PAUSE_MS) return false;
		this.reset();
		return true;
	}

	reset(): void {
		this.#speaking = false;
		this.#loud = 0;
		this.#quiet = 0;
	}
}
