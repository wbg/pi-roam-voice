import assert from "node:assert/strict";
import { it } from "node:test";
import { best, type Intent, interpret, type Said } from "../grammar.ts";

const named = (...names: string[]) => names.map((name, at) => ({ id: String(at), name }));
const SAID: Said = {
	threads: named("Upstream PRs", "Scheduler PR #80060", "Scout", "Memory notes for the triggerer"),
	projects: named("OpenDXP", "Airflow", "Open source"),
	commands: named("New session", "Switch session…", "Open settings", "Close side panel"),
	asked: undefined,
};
const kind = (text: string, said = SAID) => interpret(text, said).kind;
const write = (text: string, send = false): Intent => ({ kind: "write", text, send });
const ask = (text: string): Intent => ({ kind: "ask", text });

it("takes orders as Hex writes them down", () => {
	assert.deepEqual(interpret("Open slot 3", SAID), { kind: "slot", number: 3 });
	assert.deepEqual(interpret("Slot three.", SAID), { kind: "slot", number: 3 });
	assert.deepEqual(interpret("Slot to.", SAID), { kind: "slot", number: 2 });
	assert.deepEqual(interpret("Go to Scheduler PR.", SAID), { kind: "thread", id: "1", name: "Scheduler PR #80060" });
	assert.deepEqual(interpret("New thread and airflow", SAID), { kind: "new", project: { id: "1", name: "Airflow" } });
	assert.deepEqual(interpret("New thread.", SAID), { kind: "new", project: undefined });
	assert.deepEqual(interpret("Close side panel.", SAID), { kind: "command", id: "3", name: "Close side panel" });
	assert.deepEqual(interpret("Open settings", SAID), { kind: "command", id: "2", name: "Open settings" });
	assert.equal(kind("Settings."), "command");
	assert.deepEqual(interpret("Scroll to the top.", SAID), { kind: "scroll", to: "top" });
	const kinds = { "What needs me": "needs", "Approve.": "review", "Send it.": "send", "Scratch that.": "scratch" };
	for (const [text, is] of Object.entries(kinds)) assert.equal(kind(text), is, text);
	for (const [text, is] of Object.entries({
		"Hey Pi, stop.": "stop",
		"Talk to me.": "talk",
		"Be quiet": "mute",
		"Don't talk.": "mute",
		"Stop listening": "sleep",
		"": "nothing",
	}))
		assert.equal(kind(text), is, text);
});

it("hands whatever is no order as a whole to the operator", () => {
	for (const text of [
		"How many tabs are open here right now?",
		"Stop using the cache in this test.",
		"Open the file and fix the import.",
		"Approve the plan, but change the second step.",
		"Tell the Airflow thread to run the tests and send it.",
		"Show me why the scheduler is slow.",
	])
		assert.deepEqual(interpret(text, SAID), ask(text));
	assert.deepEqual(interpret("Type open slot three", SAID), write("Open slot three"));
});

it("writes down everything while it dictates", () => {
	assert.equal(kind("Start dictating."), "dictate");
	const dictating = { ...SAID, dictating: true };
	assert.deepEqual(interpret("Open slot 3", dictating), write("Open slot 3"));
	const long = "Fix it without touching the change log? Send it.";
	assert.deepEqual(interpret(long, dictating), write("Fix it without touching the change log?", true));
	assert.deepEqual(interpret("Run the tests and send it", dictating), write("Run the tests", true));
	assert.deepEqual(interpret("I want to send it tomorrow.", dictating), write("I want to send it tomorrow."));
	for (const [text, is] of Object.entries({
		"Send it.": "send",
		"Scratch that.": "scratch",
		"Stop dictating.": "listen",
		"Stop listening.": "sleep",
	}))
		assert.equal(kind(text, dictating), is, text);
});

it("names one thread or none", () => {
	const alike = named("Fix tests", "Fix docs");
	assert.equal(best("fix", alike), undefined);
	assert.equal(best("fix docs", alike)?.id, "1");
	assert.equal(best("upstrean prs", SAID.threads)?.id, "0");
	assert.equal(best("80061", SAID.threads), undefined);
	assert.equal(best("upstream P R s", SAID.threads)?.id, "0");
	assert.equal(best("scheduler P.R.", SAID.threads)?.id, "1");
});

it("forgives a word misheard only after go to", () => {
	assert.deepEqual(interpret("Go to Scheduler PWAR.", SAID), { kind: "thread", id: "1", name: "Scheduler PR #80060" });
	assert.equal(kind("Open Scheduler PWAR."), "ask");
	assert.equal(kind("Go to the scheduler and fix the lock."), "ask");
	assert.equal(kind("Go to foo PR."), "ask");
});

it("hears only an answer while a request is shown", () => {
	const yesNo = { ...SAID, asked: [] };
	for (const [text, is] of Object.entries({
		"Confirm.": "confirm",
		"Yes, confirm.": "confirm",
		"Decline.": "decline",
		"No.": "decline",
		"Cancel.": "close",
	}))
		assert.equal(kind(text, yesNo), is, text);
	// None of these is a yes.
	for (const text of [
		"Yes.",
		"Approve.",
		"Okay.",
		"Send it.",
		"Confirm that this is safe.",
		"Don't confirm.",
		"Open slot 1",
	])
		assert.equal(kind(text, yesNo), "unclear", text);
	const choices = { ...SAID, asked: ["Rebase", "Merge main"] };
	assert.deepEqual(interpret("Merge main.", choices), { kind: "choose", at: 1 });
	assert.deepEqual(interpret("Option one", choices), { kind: "choose", at: 0 });
	assert.equal(kind("Option three", choices), "unclear");
});

it("opens a web result only while there are some", () => {
	const found = { ...SAID, results: 3 };
	assert.deepEqual(interpret("Open the first one.", found), { kind: "result", number: 1 });
	assert.deepEqual(interpret("Show me the third result", found), { kind: "result", number: 3 });
	assert.deepEqual(interpret("Open link two", found), { kind: "result", number: 2 });
	assert.equal(kind("Open the fourth one.", found), "ask");
	assert.equal(kind("Open the first one."), "ask");
});
