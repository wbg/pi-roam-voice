// Stands in for `hex service --embedded` where no Hex and no model is: the same protocol, its words from a file, one
// line for each recording it hears. `FAKE_HEX_MODEL=no`: the model is still to fetch.
import { readFileSync } from "node:fs";
import { createServer } from "node:http";

const TOKEN = "test-token";
let installed = process.env.FAKE_HEX_MODEL !== "no";
let breaks = process.env.FAKE_HEX_BREAKS === "once";
let heard = 0;
const server = createServer((request, response) => {
	const path = request.url ?? "";
	if (request.headers.authorization !== `Bearer ${TOKEN}`) {
		response.writeHead(401).end();
	} else if (path.startsWith("/models?")) {
		response.end(JSON.stringify([{ id: "parakeet_unified_en", installed }]));
	} else if (path.includes("/prepare")) {
		response.writeHead(200, { "content-type": "text/event-stream" });
		response.write(`data: {"type":"downloading","downloadedBytes":40,"totalBytes":100}\n\ndata: {"type":"loa`);
		setTimeout(
			() => {
				if (breaks) {
					breaks = false;
					response.end(`ding"}\n\ndata: {"type":"error"}\n\n`);
					return;
				}
				installed = true;
				response.end(`ding"}\n\ndata: {"type":"ok"}\n\n`);
			},
			Number(process.env.FAKE_HEX_TAKES ?? 400),
		);
	} else if (path.startsWith("/transcriptions")) {
		let bytes = 0;
		request.on("data", (chunk: Buffer) => {
			bytes += chunk.length;
		});
		request.on("end", () => {
			const lines = readFileSync(process.env.FAKE_HEX_SAYS ?? "", "utf8").split("\n");
			response.end(JSON.stringify({ transcript: lines[heard++] ?? "", durationMs: (bytes - 44) / 32 }));
		});
	} else response.writeHead(404).end();
});
server.listen(0, "127.0.0.1", () => {
	const address = server.address();
	const port = typeof address === "object" ? address?.port : 0;
	const line = { type: "ready", url: `http://127.0.0.1:${port}`, token: TOKEN, apiVersion: "2", pid: process.pid };
	process.stdout.write(`${JSON.stringify(line)}\n`);
});
process.stdin.on("end", () => process.exit(0)).resume();
