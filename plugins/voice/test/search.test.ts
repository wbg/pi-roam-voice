import assert from "node:assert/strict";
import { it } from "node:test";
import { resultsOf, searchWeb } from "../search.ts";
import { fakeSearch } from "./fake-search.ts";

const block = (url: string, text = "Words.") =>
	`Title: A  title\nURL: ${url}\nPublished: N/A\nAuthor: N/A\nHighlights:\n${text}\n\n---\n\n`;

it("takes web pages alone for results, and cuts what they say", () => {
	const long = "y ".repeat(999);
	const found = resultsOf(
		["javascript:alert(1)", "file:///etc/passwd", "https://"].map((url) => block(url)).join("") +
			block("https://a.example/x", long) +
			block("https://b.example", "One.\n\n...\n\nTwo."),
	);
	assert.deepEqual(
		found.map(({ url, title }) => [url, title]),
		[
			["https://a.example/x", "A title"],
			["https://b.example", "A title"],
		],
	);
	assert.equal(found[0]?.text.length, 700);
	assert.equal(found[1]?.text, "One. Two.");
	assert.equal(resultsOf(block("https://a.example").repeat(9)).length, 5);
	assert.deepEqual(resultsOf("No results."), []);
});

it("searches with one request, and tells a reached limit from a failure", async () => {
	const web = await fakeSearch();
	try {
		const { kind, results } = await searchWeb("node lts", web.url);
		assert.equal(kind, "found");
		assert.equal(results.length, 2);
		assert.deepEqual(
			web.calls.map(({ tool }) => tool),
			["web_search_exa"],
		);
		web.busy = true;
		assert.equal((await searchWeb("node lts", web.url)).kind, "busy");
	} finally {
		web.close();
	}
	assert.equal((await searchWeb("node lts", web.url)).kind, "failed");
});
