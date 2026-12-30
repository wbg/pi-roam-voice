// What voice may press by itself, and what waits for a person's word.
import "@earendil-works/pi-roam/v1/testing/component";
import assert from "node:assert/strict";
import { it } from "node:test";
import { weightOf } from "../act.ts";

function weigh(html: string, at = "/w/a/b"): string {
	history.replaceState(null, "", at);
	document.body.innerHTML = html;
	const element = document.querySelector<HTMLElement>("[data-it]");
	assert.ok(element);
	return weightOf(element);
}

it("asks before it deletes, shares or changes a setting", () => {
	for (const html of [
		"<button data-it>Delete session…</button>",
		"<button data-it>Share</button>",
		'<button data-it role="switch">Threads tools</button>',
		'<span data-it role="radio">Deus Pi</span>',
		'<div role="menu"><div data-it role="menuitemradio">High</div></div>',
		'<input data-it type="checkbox" aria-label="Bash">',
		'<div role="dialog" aria-label="Share OpenDXP"><button data-it>Editor</button></div>',
	])
		assert.equal(weigh(html), "confirm", html);
	const settings = "/w/a/b/~settings";
	assert.equal(weigh('<div data-it role="option">Claude Haiku</div>', settings), "confirm");
	assert.equal(weigh('<input data-it aria-label="Name">', settings), "confirm");
});

it("moves about freely", () => {
	for (const html of [
		'<a data-it href="/w/a/settings">Settings</a>',
		"<button data-it>Show the full list</button>",
		'<button data-it role="tab">Changes</button>',
		'<input data-it placeholder="Search">',
		'<div data-it role="option">Upstream PRs</div>',
	])
		assert.equal(weigh(html), "free", html);
});

it("never answers a request by itself", () => {
	for (const label of ["Yes", "No", "Submit", "Push it"])
		assert.equal(weigh(`<div data-reveal-border><form><button data-it>${label}</button></form></div>`), "never");
});
