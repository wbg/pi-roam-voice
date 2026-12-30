// The web, by Exa's public MCP server (https://docs.exa.ai/reference/exa-mcp): one request with the words searched for, no
// account and no key, within the free limits Exa sets. The operator reads the results as text.
import type { SearchAnswer } from "./contract.ts";

const ADDRESS = "https://mcp.exa.ai/mcp";
const TOOL = "web_search_exa";
const MOST = 5;
const TEXT_MAX = 700;
const ANSWER_MAX = 500_000;
const LONGEST_MS = 15_000;

const plain = (text: string, max: number) => text.replace(/\s+/g, " ").trim().slice(0, max);

/** The results in the text the tool answers with, a block each: an address that is no web page is none. */
export function resultsOf(text: string): SearchAnswer["results"] {
	const results = text.split(/^(?=Title: .*\nURL: )/m).flatMap((block) => {
		const [, title = "", url = "", rest = ""] = /^Title: (.*)\nURL: (\S+)\n?([\s\S]*)$/.exec(block) ?? [];
		if (!/^https?:\/\//.test(url) || !URL.canParse(url) || url.length > 2000) return [];
		const words = rest.replace(/^(Published|Author): .*\n?/gm, "").replace(/^Highlights:|^\s*(---|\.\.\.)\s*$/gm, "");
		return [{ url, title: plain(title, 200) || url, text: plain(words, TEXT_MAX) }];
	});
	return results.slice(0, MOST);
}

/** Searches for `query`; `busy`: the free limit is reached for now. */
export async function searchWeb(
	query: string,
	address = process.env.RWBG_VOICE_SEARCH ?? ADDRESS,
): Promise<SearchAnswer> {
	const failed: SearchAnswer = { kind: "failed", results: [] };
	const call = { name: TOOL, arguments: { query, objective: `Answer this: ${query}`, numResults: MOST } };
	try {
		const response = await fetch(address, {
			method: "POST",
			redirect: "error",
			signal: AbortSignal.timeout(LONGEST_MS),
			headers: {
				"content-type": "application/json",
				accept: "application/json, text/event-stream",
				"user-agent": "pi-roam-voice (+https://github.com/wbg/pi-roam-voice)",
			},
			body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: call }),
		});
		if (response.status === 429) return { kind: "busy", results: [] };
		const body = await response.text();
		if (!response.ok || body.length > ANSWER_MAX) return failed;
		// An event stream of one event, or the answer alone.
		const { result } = JSON.parse(/^data: (.*)$/m.exec(body)?.[1] ?? body);
		const text = result?.content?.[0]?.text;
		if (typeof text !== "string") return failed;
		if (result.isError === true) return /rate limit|429/i.test(text) ? { kind: "busy", results: [] } : failed;
		return { kind: "found", results: resultsOf(text) };
	} catch {
		return failed;
	}
}
