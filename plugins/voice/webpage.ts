// A web page as text, fetched by the machine Pi runs on. That machine stands inside the person's network, so only public
// addresses are asked: each is checked as it is connected to, for every redirect again.
import { type LookupAddress, lookup } from "node:dns";
import { type IncomingMessage, request as plainRequest } from "node:http";
import { request as safeRequest } from "node:https";
import { BlockList, isIP } from "node:net";
import type { PageAnswer } from "./contract.ts";

const LONGEST_MS = 15_000;
const MOST_BYTES = 3_000_000;
const MOST_HOPS = 5;
const TEXT_MAX = 16_000;
/** Less than this says nothing: such a page draws itself with scripts. */
const TEXT_MIN = 80;

const closed = new BlockList();
for (const [net, bits] of [
	["0.0.0.0", 8],
	["10.0.0.0", 8],
	["100.64.0.0", 10],
	["127.0.0.0", 8],
	["169.254.0.0", 16],
	["172.16.0.0", 12],
	["192.0.0.0", 24],
	["192.0.2.0", 24],
	["192.88.99.0", 24],
	["192.168.0.0", 16],
	["198.18.0.0", 15],
	["198.51.100.0", 24],
	["203.0.113.0", 24],
	["224.0.0.0", 3],
] as const)
	closed.addSubnet(net, bits, "ipv4");
/** Of IPv6 only what is given out for the public net, without the parts of it that lead to other addresses. */
const open6 = new BlockList();
open6.addSubnet("2000::", 3, "ipv6");
const closed6 = new BlockList();
closed6.addSubnet("2001::", 23, "ipv6");
closed6.addSubnet("2001:db8::", 32, "ipv6");
closed6.addSubnet("2002::", 16, "ipv6");
closed6.addSubnet("3fff::", 20, "ipv6");

/** Whether `address`, an IP, is one of the public net. */
export function isPublic(address: string): boolean {
	const family = isIP(address);
	if (family === 4) return !closed.check(address, "ipv4");
	return family === 6 && open6.check(address, "ipv6") && !closed6.check(address, "ipv6");
}

class Closed extends Error {}

/** One request, connected to nothing that `allowed` refuses. */
function ask(url: URL, allowed: (address: string) => boolean, signal: AbortSignal): Promise<IncomingMessage> {
	return new Promise((done, fail) => {
		const host = url.hostname.replace(/^\[|\]$/g, "");
		// An address in numbers is looked up by nobody.
		if (isIP(host) !== 0 && !allowed(host)) return fail(new Closed());
		const request = (url.protocol === "https:" ? safeRequest : plainRequest)(url, {
			signal,
			agent: false,
			headers: {
				accept: "text/html, text/plain;q=0.9, application/json;q=0.8",
				"accept-encoding": "identity",
				"user-agent": "pi-roam-voice (+https://github.com/wbg/pi-roam-voice)",
			},
			lookup: (name, options, answer) =>
				lookup(name, { ...options, all: true }, (error, found: LookupAddress[]) => {
					const [first] = found ?? [];
					if (error !== null || first === undefined) return answer(error ?? new Error("no address"), "", 0);
					if (!found.every(({ address }) => allowed(address))) return answer(new Closed(), "", 0);
					if (options.all === true) return answer(null, found);
					answer(null, first.address, first.family);
				}),
		});
		request.on("response", done);
		request.on("error", fail);
		request.end();
	});
}

async function bodyOf(response: IncomingMessage): Promise<Buffer> {
	const pieces: Buffer[] = [];
	let size = 0;
	for await (const piece of response as AsyncIterable<Buffer>) {
		pieces.push(piece);
		size += piece.length;
		// A page this long has said enough.
		if (size >= MOST_BYTES) break;
	}
	return Buffer.concat(pieces);
}

/** Reads the page at `address`; `allowed` says which IPs may be asked. */
export async function readPage(address: string, allowed = isPublic): Promise<PageAnswer> {
	const none = (kind: PageAnswer["kind"]): PageAnswer => ({ kind, url: address, title: "", text: "" });
	const signal = AbortSignal.timeout(LONGEST_MS);
	try {
		let url = new URL(address);
		for (let hop = 0; hop <= MOST_HOPS; hop++) {
			if (!/^https?:$/.test(url.protocol) || url.username !== "" || url.password !== "") return none("closed");
			const response = await ask(url, allowed, signal);
			const { statusCode: status = 0, headers } = response;
			if (status >= 300 && status < 400 && headers.location !== undefined) {
				response.destroy();
				url = new URL(headers.location, url);
				continue;
			}
			const type = headers["content-type"] ?? "text/html";
			const readable = /^(text\/|application\/(json|xhtml\+xml|xml))/i.test(type);
			if (
				status !== 200 ||
				!readable ||
				/[a-z]/i.test((headers["content-encoding"] ?? "").replace("identity", ""))
			) {
				response.destroy();
				if ([401, 403, 429, 451].includes(status)) return none("refused");
				return none(status === 404 || status === 410 ? "missing" : status === 200 ? "unreadable" : "failed");
			}
			const body = await bodyOf(response);
			const charset = /charset="?([\w-]+)/i.exec(type)?.[1] ?? "utf-8";
			const words = new TextDecoder(charset).decode(body);
			const { title, text } = /html|xml/i.test(type) ? textOf(words) : { title: "", text: words.trim() };
			if (text.length < TEXT_MIN && /html/i.test(type)) return none("empty");
			return {
				kind: "read",
				url: url.href,
				title: title.slice(0, 200) || url.hostname,
				text: text.length > TEXT_MAX ? `${text.slice(0, TEXT_MAX)}… (cut here: the page is longer)` : text,
			};
		}
		return none("failed");
	} catch (error) {
		return none(error instanceof Closed ? "closed" : "failed");
	}
}

const SILENT = new Set([
	"script",
	"style",
	"noscript",
	"template",
	"svg",
	"nav",
	"footer",
	"aside",
	"iframe",
	"select",
]);
const INLINE = new Set([
	"a",
	"abbr",
	"b",
	"code",
	"em",
	"i",
	"kbd",
	"mark",
	"s",
	"small",
	"span",
	"strong",
	"sub",
	"sup",
]);
const SIGNS: Readonly<Record<string, string>> = {
	amp: "&",
	lt: "<",
	gt: ">",
	quot: '"',
	apos: "'",
	nbsp: " ",
	ndash: "–",
	mdash: "—",
	hellip: "…",
	rsquo: "’",
	lsquo: "‘",
	ldquo: "“",
	rdquo: "”",
};

const signsIn = (text: string) =>
	text.replace(/&(?:#(\d{1,7})|#x([\da-f]{1,6})|([a-z]{2,8}));/gi, (whole, ten, sixteen, name) => {
		if (name !== undefined) return SIGNS[name.toLowerCase()] ?? whole;
		const code = ten === undefined ? Number.parseInt(sixteen, 16) : Number(ten);
		return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : whole;
	});

/** The words of an HTML page, its main part where it names one. Goes through it once, however it is written. */
export function textOf(html: string): { readonly title: string; readonly text: string } {
	// Of the same length, unlike `toLowerCase`: a place in one is the place in the other.
	const small = html.replace(/[A-Z]+/g, (letters) => letters.toLowerCase());
	const titleAt = small.indexOf("<title");
	const titleFrom = titleAt < 0 ? -1 : small.indexOf(">", titleAt) + 1;
	const titleEnd = titleFrom <= 0 ? -1 : small.indexOf("</title", titleFrom);
	const title = titleEnd < 0 ? "" : signsIn(html.slice(titleFrom, titleEnd)).replace(/\s+/g, " ").trim();

	const mainAt = small.indexOf("<main");
	const mainEnd = small.lastIndexOf("</main");
	const bodyAt = Math.max(0, small.indexOf("<body"), titleEnd);
	let [at, end] = mainAt >= 0 && mainEnd > mainAt ? [mainAt, mainEnd] : [bodyAt, html.length];
	const parts: string[] = [];
	while (at < end) {
		const tag = html.indexOf("<", at);
		if (tag < 0 || tag >= end) {
			parts.push(html.slice(at, end));
			break;
		}
		parts.push(html.slice(at, tag));
		if (small.startsWith("<!--", tag)) {
			const over = html.indexOf("-->", tag);
			at = over < 0 ? end : over + 3;
			continue;
		}
		const name = /^<\/?([a-z][a-z0-9]*)/.exec(small.slice(tag, tag + 20))?.[1];
		if (name === undefined) {
			parts.push("<");
			at = tag + 1;
			continue;
		}
		const over = html.indexOf(">", tag);
		if (over < 0) break;
		at = over + 1;
		if (!INLINE.has(name)) parts.push("\n");
		if (SILENT.has(name) && small[tag + 1] !== "/") {
			const close = small.indexOf(`</${name}`, at);
			at = close < 0 ? end : close;
		}
	}
	const lines = signsIn(parts.join("")).split("\n");
	const text = lines.map((line) => line.replace(/\s+/g, " ").trim()).filter((line) => line !== "");
	return { title, text: text.join("\n") };
}
