import assert from "node:assert/strict";
import { it } from "node:test";
import { type Watched, watchOf } from "../alerts.ts";
import { talkOf } from "../reach.ts";
import { dueOf } from "../reminders.ts";

/** Follows a watched thread through what is seen of it: the news on the way, and how it is watched at the end. */
function follow(start: Watched, seen: readonly (readonly ["working" | "idle" | "failed" | "unread", boolean])[]) {
	let watch: Watched | undefined = start;
	const news: string[] = [];
	for (const [mark, asks] of seen) {
		if (watch === undefined) break;
		const next = watchOf(watch, { mark, asks });
		watch = next.watch;
		if (next.news !== undefined) news.push(next.news);
	}
	return { news, watch };
}

it("never takes a question for the end", () => {
	// It asks, is answered, works on and is done.
	const seen = [
		["working", false],
		["idle", true],
		["unread", true],
		["idle", false],
		["working", false],
		["unread", false],
	] as const;
	assert.deepEqual(follow("working", seen), { news: ["asks", "done"], watch: undefined });
	// A command that waits for a yes: its agent counts as working all the while.
	const parked = [
		["working", true],
		["working", false],
		["failed", false],
	] as const;
	assert.deepEqual(follow("working", parked), { news: ["asks", "failed"], watch: undefined });
});

it("waits for one at rest to work first, and says no old question again", () => {
	assert.deepEqual(
		follow("rest", [
			["idle", false],
			["unread", false],
		]),
		{ news: [], watch: "rest" },
	);
	assert.deepEqual(follow("asked", [["idle", true]]), { news: [], watch: "asked" });
});

it("knows when a reminder is due", () => {
	const now = new Date(2026, 11, 30, 21, 5).getTime();
	assert.equal(dueOf({ in: 10 }, now), now + 600_000);
	assert.equal(dueOf({ at: "21:30" }, now), new Date(2026, 11, 30, 21, 30).getTime());
	assert.equal(dueOf({ at: "9:00" }, now), new Date(2026, 11, 31, 9, 0).getTime());
	for (const when of [{ in: 0 }, { in: -5 }, { in: 20_000 }, { at: "25:00" }, { at: "noon" }, {}])
		assert.equal(dueOf(when, now), undefined);
});

it("tells a thread's talk without who sent it and what was run", () => {
	const entry = (role: string, content: unknown) => ({ model: [{ role, content }] });
	const text = (words: string) => [{ type: "text", text: words }];
	const entries = [
		entry("user", '<sender kind="person" name="Ann"/>\nFix the tests.'),
		entry("assistant", [...text("Looking."), { type: "toolCall", name: "bash" }]),
		entry("toolResult", text("secret output")),
		entry("assistant", text("Fixed.")),
	];
	assert.equal(talkOf({ entries } as never), "TO IT: Fix the tests.\nITS AGENT: Looking.\nITS AGENT: Fixed.");
	const long = Array(40).fill(entry("assistant", text("x".repeat(900))));
	assert.ok(talkOf({ entries: long } as never).length <= 6100);
});
