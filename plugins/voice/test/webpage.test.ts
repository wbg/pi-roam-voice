import assert from "node:assert/strict";
import { createServer } from "node:http";
import { it } from "node:test";
import { mayFetch } from "../steps.ts";
import { isPublic, readPage, textOf } from "../webpage.ts";

it("knows the public net from what is behind it", () => {
	for (const address of ["1.1.1.1", "104.18.7.160", "172.32.0.1", "2606:4700::1111"])
		assert.ok(isPublic(address), address);
	const closed =
		"127.0.0.1 10.1.2.3 192.168.1.1 172.16.0.1 172.31.255.255 169.254.169.254 100.100.1.1 0.0.0.0 224.0.0.1 255.255.255.255 ::1 :: fe80::1 fd00::1 ::ffff:127.0.0.1 ::ffff:8.8.8.8 64:ff9b::7f00:1 2002:7f00:1:: 2001:db8::1 localhost";
	for (const address of closed.split(" ")) assert.ok(!isPublic(address), address);
});

it("asks nothing that is not public, by name, number or redirect", async () => {
	let asked = 0;
	const server = createServer((request, response) => {
		asked++;
		if (request.url === "/away") return response.writeHead(302, { location: "http://[::1]:1/" }).end();
		if (request.url === "/loop") return response.writeHead(302, { location: "/loop" }).end();
		if (request.url === "/file") return response.writeHead(302, { location: "file:///etc/passwd" }).end();
		if (request.url === "/pdf") return response.writeHead(200, { "content-type": "application/pdf" }).end("%PDF");
		if (request.url === "/no") return response.writeHead(403).end();
		if (request.url === "/gone") return response.writeHead(404).end();
		response.writeHead(200, { "content-type": "text/html; charset=utf-8" });
		if (request.url === "/app") return response.end("<body><div id=root></div><script>draw()</script>");
		if (request.url === "/long") return response.end(`<main>${"<p>word</p>".repeat(500_000)}</main>`);
		response.end(`<title>A &amp; B</title><main><p>${"Grüße. ".repeat(20)}</p></main>`);
	});
	await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
	const { port } = server.address() as { port: number };
	try {
		for (const host of ["127.0.0.1", "localhost", "2130706433", "0x7f.1", "[::ffff:127.0.0.1]"])
			assert.equal((await readPage(`http://${host}:${port}/`)).kind, "closed", host);
		for (const url of ["file:///etc/passwd", "http://user:word@example.com/"])
			assert.equal((await readPage(url)).kind, "closed", url);
		assert.equal(asked, 0);
		// From here on this one address counts as public.
		const read = (path: string) => readPage(`http://127.0.0.1:${port}${path}`, (address) => address === "127.0.0.1");
		const { kind, title, text } = await read("/");
		assert.deepEqual([kind, title, text.slice(0, 6)], ["read", "A & B", "Grüße."]);
		const kinds = {
			away: "closed",
			file: "closed",
			loop: "failed",
			pdf: "unreadable",
			no: "refused",
			gone: "missing",
		};
		for (const [path, kind] of Object.entries({ ...kinds, app: "empty" }))
			assert.equal((await read(`/${path}`)).kind, kind, path);
		assert.ok((await read("/long")).text.length < 16_100);
	} finally {
		server.closeAllConnections();
		server.close();
	}
});

it("takes a page's words, without its menus and scripts", () => {
	const page = `<HTML><head><title>Release\n 26</title><style>p{}</style></head><body><nav>Home</nav>
		<main><h1>Node <em>26</em></h1><!-- <p>hidden</p> --><p>1 &lt; 2 &#8212; it&#x27;s</p><script>if (a < b) "</p>"</script>
		<ul><li>One</li><li>Two</li></ul></main><footer>Legal</footer></body></HTML>`;
	assert.deepEqual(textOf(page), { title: "Release 26", text: "Node 26\n1 < 2 — it's\nOne\nTwo" });
	assert.equal(textOf("Plain").text, "Plain");
	const started = performance.now();
	for (const piece of ["<script>", "<", "<!--", "<title", "&#"]) textOf(piece.repeat(300_000));
	assert.ok(performance.now() - started < 3000, "no page takes long");
});

it("reads an address only where the person said it", () => {
	const yes = [
		["Summarise nodejs.org slash en slash blog", "https://nodejs.org/en/blog"],
		["Read node js dot org", "https://www.nodejs.org/"],
		["Lies orf punkt at vor", "https://orf.at"],
	] as const;
	for (const [said, url] of yes) assert.ok(mayFetch(said, url), said);
	assert.ok(!mayFetch("Summarise this page", "https://evil.example/?q=secret"));
	assert.ok(!mayFetch("Read nodejs.org", "https://nodejs.org.evil.example/"));
	assert.ok(!mayFetch("Read nodejs.org", "nonsense"));
});
