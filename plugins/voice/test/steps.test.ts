import assert from "node:assert/strict";
import { it } from "node:test";
import { answerOf, asksForModel, asksToSend, asksToStart, weighty } from "../steps.ts";

it("reads the steps it knows and no others", () => {
	const text = `Sure:\n\`\`\`json
{"say": " Opened it. ", "do": [{"open": "t2"}, {"write": "Run the tests", "to": "t1"}, {"write": "Draft", "send": false},
 {"new": null}, {"run": "rm -rf /"}, "press", {"scroll": "sideways"}, {"press": 4}, {"approve": "yes"}, {"approve": true}], "look": "yes"}
\`\`\``;
	assert.deepEqual(answerOf(text), {
		say: "Opened it.",
		steps: [
			{ kind: "open", ref: "t2" },
			{ kind: "write", text: "Run the tests", to: "t1", send: true },
			{ kind: "write", text: "Draft", to: undefined, send: false },
			{ kind: "new", ref: undefined },
			{ kind: "approve" },
		],
		look: false,
	});
	assert.deepEqual(answerOf("Two threads are working."), { say: "Two threads are working.", steps: [], look: false });
	assert.equal(answerOf(JSON.stringify({ do: Array(50).fill({ back: true }) })).steps.length, 12);
});

it("knows what waits for a person's word", () => {
	for (const label of [
		"Delete session…",
		"Share",
		"Turn off",
		"Archive project",
		"Apply",
		"Löschen",
		"Sign out",
		"Yes",
	])
		assert.ok(weighty(label), label);
	for (const label of ["Chat", "Files", "New terminal", "Rename session…", "Show sidebar", "Split right"])
		assert.ok(!weighty(label), label);
});

it("sends only for someone who asked for it", () => {
	for (const said of ["Tell the Airflow thread to rebase", "Ask Scout what it found", "Let Scout know I am done"])
		assert.ok(asksToSend(said), said);
	for (const said of ["What did Scout find?", "Open the Airflow thread"]) assert.ok(!asksToSend(said), said);
});

it("reads what a thread is started with, and leaves out what is empty", () => {
	const start = { project: "p2", name: " Flaky tests ", model: "", message: "Fix them." };
	const steps = [
		{ start },
		{ start: {} },
		{ start: "p2" },
		{ read: "t1" },
		{ watch: "t2" },
		{ search: " node lts " },
		{ fetch: "w1" },
	];
	assert.deepEqual(answerOf(JSON.stringify({ say: "", do: steps })).steps, [
		{ kind: "start", project: "p2", name: "Flaky tests", model: undefined, message: "Fix them." },
		{ kind: "start", project: undefined, name: undefined, model: undefined, message: undefined },
		{ kind: "read", ref: "t1", all: false },
		{ kind: "watch", ref: "t2" },
		{ kind: "search", query: "node lts" },
		{ kind: "fetch", page: "w1" },
	]);
	for (const said of [
		"Start a session in Airflow",
		"Open a new thread and fix the tests",
		"Kick off another one",
		"I need two agents",
		"Put an agent on it",
	])
		assert.ok(asksToStart(said), said);
	for (const said of ["What did Scout say?", "Is it raining?", "What did the agent say?"])
		assert.ok(!asksToStart(said), said);
});

it("takes a model only where one was named", () => {
	assert.ok(asksForModel("Start a session on Sonnet", "Claude Sonnet 5.6"));
	assert.ok(asksForModel("Start one with a cheaper model", "Claude Haiku 5.5"));
	assert.ok(!asksForModel("Start a session in Airflow for the 5.6 release", "Claude Sonnet 5.6"));
});

it("reads reminders and announcements", () => {
	const steps = [
		{ remind: "Call Anna", in: 10 },
		{ remind: "Lunch", at: "12:30" },
		{ remind: "No time" },
		{ forget: "r1" },
		{ announce: true },
		{ announce: "yes" },
		{ read: "t1", all: true },
	];
	assert.deepEqual(answerOf(JSON.stringify({ say: "", do: steps })).steps, [
		{ kind: "remind", text: "Call Anna", in: 10 },
		{ kind: "remind", text: "Lunch", at: "12:30" },
		{ kind: "forget", ref: "r1" },
		{ kind: "announce", on: true },
		{ kind: "read", ref: "t1", all: true },
	]);
});
