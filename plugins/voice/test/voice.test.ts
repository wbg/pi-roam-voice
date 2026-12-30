// Voice from the microphone to what it does. The microphone is the page's own sound; Hex is `fake-hex.ts`, or the real
// one: VOICE_REAL a folder with `run.sh` (Hex) and `wav/<sentence>.wav` (the sentences below, spoken).
import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { it } from "node:test";
import { fileURLToPath } from "node:url";
import {
	BACKGROUND_CONTEXT as context,
	type KindName,
	ThingsList,
	until,
	type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { Project } from "@earendil-works/pi-roam/v1/coding";
import { makeThing, makeWorkspace, Things } from "@earendil-works/pi-roam/v1/server";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import {
	BROWSER_SKIP,
	callAnswer,
	ids,
	openPage,
	owner,
	TEST_MODEL_PROVIDER,
	testModelProvider,
} from "@earendil-works/pi-roam/v1/testing";
import { machine } from "../systems.ts";
import { fakeSearch } from "./fake-search.ts";

const ROOT = fileURLToPath(new URL("../", import.meta.url));
/** Folders of plugins voice works with, where they are at hand: a command's approval, and numbered slots. */
const { ASK_FIRST, HUD } = process.env;
const MORE = (process.env.WITH ?? "").split(":").filter((each) => each !== "");
const REAL = process.env.VOICE_REAL;
// Pi keeps silent here but where it is about its voice.
process.env.RWBG_VOICE_PIPER = "none";
const QUESTION =
	"return await tools.pi__things__workspace__ask({ question: 'Push the branch?', choices: ['Push it', 'Leave it'] })";

/** A microphone that hears what `__speak` plays. */
const MICROPHONE = `(() => {
	const context = new AudioContext();
	const heard = context.createMediaStreamDestination();
	navigator.mediaDevices.getUserMedia = async () => (await context.resume(), heard.stream.clone());
	window.__loop = (stream) => context.createMediaStreamSource(stream).connect(heard);
	window.__speak = async (file) => {
		await context.resume();
		let source;
		if (file === null) {
			source = context.createOscillator();
			source.frequency.value = 220;
			const loud = context.createGain();
			loud.gain.value = 0.3;
			source.connect(loud).connect(heard);
			source.start();
			source.stop(context.currentTime + 0.7);
		} else {
			const bytes = Uint8Array.from(atob(file), (sign) => sign.charCodeAt(0));
			source = context.createBufferSource();
			source.buffer = await context.decodeAudioData(bytes.buffer);
			source.connect(heard);
			source.start();
		}
		await new Promise((done) => { source.onended = done; });
	};
})()`;

it("has the operator understand the rest", { skip: BROWSER_SKIP }, async () => {
	const folder = mkdtempSync(join(tmpdir(), "voice-"));
	const says = join(folder, "says");
	const lines = [
		"How many tabs are open here right now?",
		"Could you bring me to the one about the scheduler?",
		"Tell the upstream thread to run the tests.",
		"The scheduler one, rebase it.",
		"Cancel.",
		"The scheduler one, rebase it.",
		"Confirm.",
	];
	writeFileSync(says, lines.join("\n"));
	process.env.FAKE_HEX_SAYS = says;
	process.env.RWBG_VOICE_HEX = JSON.stringify([
		process.execPath,
		fileURLToPath(new URL("./fake-hex.ts", import.meta.url)),
	]);
	const viewport = { width: 1455, height: 840, phone: false };
	const page = await openPage({ plugins: [ROOT, TEST_MODEL_PROVIDER, ...MORE], as: owner, viewport }, context);
	const { browser, server } = page;
	const wait = (ms: number) => browser.evaluate(`new Promise((done) => setTimeout(done, ${ms}))`);
	const did = `(document.querySelector("[data-voice-did]")?.textContent ?? "")`;
	const said = `[...document.querySelectorAll("[data-transcript-user]")].map((each) => each.textContent).join("|")`;
	const say = async () => {
		if ((await browser.evaluate(`document.querySelector("[data-voice-panel=on]") === null`)) === true)
			await browser.click("[data-voice-button]");
		await browser.wait(`document.querySelector("[data-voice-panel=on]")`);
		await wait(900);
		await browser.evaluate("window.__speak(null)");
	};
	const answer = (value: unknown) => JSON.stringify(value);
	const rebase = answer({ say: "Asked it to rebase.", do: [{ write: "Rebase on main.", to: "t2" }] });
	try {
		const by = { kind: "person", person: page.as.person } as const;
		const pi = await server.host.root(async (ctx) => (await ctx.get(Things, {})).pi({}, ctx), context);
		// Each session's model starts this over: the two threads answer their first message with its first line.
		const script = [
			answer({ say: "One tab is open: Chat.", do: [] }),
			answer({ say: "Here it is.", do: [{ open: "t1" }] }),
			answer({ say: "Told it.", do: [{ write: "Run the tests.", to: "t2", send: true }] }),
			rebase,
			rebase,
		];
		const provider = await testModelProvider(server, { workspace: pi, by: page.as, script }, context);
		const model = { provider, model: ids.model("faux-1"), thinking: "off" } as const;
		const make = (name: string) =>
			server.host.root(async (ctx) => {
				const made = { workspace: pi, name, input: { model }, by } as const;
				return (await makeWorkspace(await ctx.get(Things, {}), SessionWorkspace, made, ctx)).workspace;
			}, context);
		const pulls = await make("Upstream PRs");
		const scheduler = await make("Scheduler PR");
		await page.open(`/w/${pi}/${pulls}?app=pi.coding.app`);
		await browser.wait(`document.querySelector("[data-composer-field]")`);
		await browser.evaluate(MICROPHONE);
		const at = (session: string) => `location.pathname.includes(${JSON.stringify(session)})`;

		await say();
		await browser.wait(`document.querySelector("[data-voice-working]")`);
		await browser.screenshot(join(ROOT, "shots", "working.png"));
		await browser.wait(`${did} === "One tab is open: Chat."`);
		await browser.screenshot(join(ROOT, "shots", "answered.png"));
		// What the operator read: the words and the page; and it stays out of the slots.
		await say();
		await browser.evaluate(`(() => {
			window.__closed = 0;
			new MutationObserver((all) => {
				for (const { target } of all) if (target.hasAttribute("data-leaving")) window.__closed++;
			}).observe(document.querySelector("[data-voice-panel]"), { attributeFilter: ["data-leaving"] });
		})()`);
		await browser.wait(at(scheduler));
		await browser.wait(`${did} === "Here it is."`);
		assert.equal(await browser.evaluate("window.__closed"), 0, "the panel stays from the words to the answer");
		await say();
		await browser.wait(at(pulls));
		await browser.wait(`${said}.includes("Run the tests.")`);
		await browser.wait(`${did} === "Told it."`);
		await browser.wait(`!document.querySelector("[data-composer-stop]")`);
		await wait(600);

		// Nobody said to send anything: it asks first, and a cancel leaves it.
		await say();
		await browser.wait(
			`document.querySelector("[data-voice-pending]")?.textContent.includes("Send: Rebase on main.")`,
		);
		await wait(500);
		await browser.screenshot(join(ROOT, "shots", "pending.png"));
		await say();
		await browser.wait(`document.querySelector("[data-voice-pending]") === null`);
		assert.ok(await browser.evaluate(at(pulls)), "nothing was opened");
		await say();
		await browser.wait(`document.querySelector("[data-voice-pending]")`);
		await wait(800);
		await say();
		await browser.wait(at(scheduler));
		await browser.wait(`${said}.includes("Rebase on main.")`);
		assert.deepEqual(browser.errors, []);
	} finally {
		await page.close(context);
		rmSync(folder, { recursive: true, force: true });
	}
});

it("listens always once switched on, and still waits for a confirm", { skip: BROWSER_SKIP }, async () => {
	const folder = mkdtempSync(join(tmpdir(), "voice-"));
	const says = join(folder, "says");
	const lines = [
		"How many tabs are open?",
		"No, I had lunch already, thanks.",
		"Do something about this thread.",
		"Yes, sure.",
		"Cancel.",
		"Do something about this thread.",
		"Confirm.",
		"Which one is this?",
		"Archive session.",
		"Cancel.",
		"Stop listening.",
	];
	writeFileSync(says, lines.join("\n"));
	process.env.FAKE_HEX_SAYS = says;
	process.env.RWBG_VOICE_HEX = JSON.stringify([
		process.execPath,
		fileURLToPath(new URL("./fake-hex.ts", import.meta.url)),
	]);
	const viewport = { width: 1455, height: 840, phone: false };
	const page = await openPage({ plugins: [ROOT, TEST_MODEL_PROVIDER, ...MORE], as: owner, viewport }, context);
	const { browser, server } = page;
	const wait = (ms: number) => browser.evaluate(`new Promise((done) => setTimeout(done, ${ms}))`);
	const did = `(document.querySelector("[data-voice-did]")?.textContent ?? "")`;
	const closed = `(document.querySelector("[data-voice-panel]") === null)`;
	const on = `document.querySelector("[data-voice-always][aria-pressed=true]")`;
	const listening = `document.querySelector("[data-voice-button][aria-pressed=true]")`;
	/** Speaks, pressing nothing. */
	const speak = async () => {
		await wait(900);
		await browser.evaluate("window.__speak(null)");
	};
	const answer = (value: unknown) => JSON.stringify(value);
	const message = answer({ say: "Asked it.", do: [{ write: "Clean up.", send: true }] });
	try {
		const by = { kind: "person", person: page.as.person } as const;
		const pi = await server.host.root(async (ctx) => (await ctx.get(Things, {})).pi({}, ctx), context);
		const script = [
			answer({ say: "One tab.", do: [] }),
			answer({ say: "", do: [] }),
			message,
			message,
			answer({ say: "Upstream PRs.", do: [] }),
		];
		const provider = await testModelProvider(server, { workspace: pi, by: page.as, script }, context);
		const model = { provider, model: ids.model("faux-1"), thinking: "off" } as const;
		const session = await server.host.root(async (ctx) => {
			const made = { workspace: pi, name: "Upstream PRs", input: { model }, by } as const;
			return (await makeWorkspace(await ctx.get(Things, {}), SessionWorkspace, made, ctx)).workspace;
		}, context);
		await page.open(`/w/${pi}/${session}?app=pi.coding.app`);
		await browser.wait(`document.querySelector("[data-composer-field]")`);
		await browser.evaluate(MICROPHONE);
		await browser.click("[data-voice-always]");
		await browser.wait(`${on} && ${listening}`);
		await wait(600);
		assert.equal(await browser.evaluate(closed), true, "nothing covers the page while nobody speaks");
		await browser.screenshot(join(ROOT, "shots", "always.png"));

		await speak();
		await browser.wait(`${did} === "One tab."`);
		await browser.wait(closed);
		// Said to somebody else: no word about it, and it goes on.
		await speak();
		await browser.wait(`!${closed}`);
		await browser.wait(closed);
		assert.ok(await browser.evaluate(`${on} && ${listening} && true`));

		const sent = `[...document.querySelectorAll("[data-transcript-user]")].length`;
		const pending = `document.querySelector("[data-voice-pending]")`;
		await speak();
		await browser.wait(pending);
		await wait(800);
		await speak();
		await browser.wait(`/Say “confirm”/.test(${did})`);
		assert.equal(await browser.evaluate(sent), 0, "a yes is no confirm");
		await speak();
		await browser.wait(`${pending} === null`);
		assert.equal(await browser.evaluate(sent), 0);
		await speak();
		await browser.wait(pending);
		await wait(800);
		await speak();
		await browser.wait(`${sent} === 1`);

		// Behind another page the microphone is closed; back in front it opens by itself.
		await browser.evaluate(`Object.defineProperty(document, "visibilityState", { value: "hidden", configurable: true });
			document.dispatchEvent(new Event("visibilitychange"))`);
		await browser.wait(`${listening} === null && ${on}`);
		await browser.evaluate(`delete document.visibilityState; document.dispatchEvent(new Event("visibilitychange"))`);
		await browser.wait(listening);
		await speak();
		await browser.wait(`${did} === "Upstream PRs."`);
		// Said by its very name, a command that weighs waits as well.
		await speak();
		await browser.wait(`/Archive session.*Upstream PRs/.test(${pending}?.textContent)`);
		await wait(800);
		await speak();
		await browser.wait(`${pending} === null`);
		assert.ok(await browser.evaluate(`location.pathname.includes(${JSON.stringify(session)})`));
		await speak();
		await browser.wait(`${on} === null && ${listening} === null`);
		assert.deepEqual(browser.errors, []);
	} finally {
		await page.close(context);
		rmSync(folder, { recursive: true, force: true });
	}
});

it("talks back and never listens to itself", { skip: BROWSER_SKIP }, async () => {
	const folder = mkdtempSync(join(tmpdir(), "voice-"));
	const says = join(folder, "says");
	const spoken = join(folder, "spoken");
	// Did it hear itself, the lines would run out of step, and its "say confirm" be a confirm.
	const lines = ["How many tabs are open?", "Do something about this thread.", "Confirm.", "Be quiet.", "And now?"];
	writeFileSync(says, lines.join("\n"));
	writeFileSync(spoken, "");
	process.env.FAKE_HEX_SAYS = says;
	process.env.FAKE_PIPER_SAID = spoken;
	const fake = (name: string) => JSON.stringify([process.execPath, fileURLToPath(new URL(name, import.meta.url))]);
	process.env.RWBG_VOICE_HEX = fake("./fake-hex.ts");
	process.env.RWBG_VOICE_PIPER = fake("./fake-piper.ts");
	const viewport = { width: 1455, height: 840, phone: false };
	const page = await openPage({ plugins: [ROOT, TEST_MODEL_PROVIDER, ...MORE], as: owner, viewport }, context);
	const { browser, server } = page;
	const wait = (ms: number) => browser.evaluate(`new Promise((done) => setTimeout(done, ${ms}))`);
	const did = `(document.querySelector("[data-voice-did]")?.textContent ?? "")`;
	const saidAloud = () => readFileSync(spoken, "utf8").trim().split("\n");
	const until = async (words: string) => {
		for (let tries = 0; tries < 100 && !saidAloud().includes(words); tries++) await wait(100);
		assert.ok(saidAloud().includes(words), `${words} in ${saidAloud().join(" | ")}`);
	};
	const speak = async () => {
		await wait(900);
		await browser.evaluate("window.__speak(null)");
	};
	const answer = (value: unknown) => JSON.stringify(value);
	try {
		const by = { kind: "person", person: page.as.person } as const;
		const pi = await server.host.root(async (ctx) => (await ctx.get(Things, {})).pi({}, ctx), context);
		const script = [
			answer({ say: "One tab is open. It is the chat.", do: [] }),
			answer({ say: "Asked it.", do: [{ write: "Clean up.", send: true }] }),
			answer({ say: "Still one.", do: [] }),
		];
		const provider = await testModelProvider(server, { workspace: pi, by: page.as, script }, context);
		const model = { provider, model: ids.model("faux-1"), thinking: "off" } as const;
		const session = await server.host.root(async (ctx) => {
			const made = { workspace: pi, name: "Upstream PRs", input: { model }, by } as const;
			return (await makeWorkspace(await ctx.get(Things, {}), SessionWorkspace, made, ctx)).workspace;
		}, context);
		await page.open(`/w/${pi}/${session}?app=pi.coding.app`);
		await browser.wait(`document.querySelector("[data-composer-field]")`);
		// This microphone hears what the loudspeakers would play, and no browser takes that out again. The loudspeakers
		// themselves get nothing: the browser of a test has no window, but it would be heard in the room.
		await browser.evaluate(MICROPHONE);
		await browser.evaluate(`(() => {
			const connect = AudioNode.prototype.connect;
			AudioNode.prototype.connect = function (to, ...rest) {
				if (to instanceof AudioDestinationNode && this instanceof DynamicsCompressorNode) {
					const tap = this.context.createMediaStreamDestination();
					connect.call(this, tap);
					window.__loop(tap.stream);
					return to;
				}
				return connect.call(this, to, ...rest);
			};
		})()`);
		await browser.click("[data-voice-always]");
		await browser.wait(`document.querySelector("[data-voice-button][aria-pressed=true]")`);
		const talking = `/Speaking/i.test(document.querySelector("[data-voice-panel]")?.textContent)`;
		const silent = `!${talking}`;

		await speak();
		await browser.wait(`${did} === "One tab is open. It is the chat."`);
		await browser.wait(talking);
		await browser.wait(`document.querySelector("[data-voice-did] [class*=spoken]")`);
		await wait(900);
		await browser.screenshot(join(ROOT, "shots", "talking.png"));
		await until("It is the chat.");
		await browser.wait(silent);
		await wait(1500);

		const pending = `document.querySelector("[data-voice-pending]")`;
		await speak();
		await browser.wait(pending);
		await until("Say confirm, or cancel.");
		await browser.wait(silent);
		await wait(1500);
		assert.ok(await browser.evaluate(`${pending} !== null`), "its own confirm confirms nothing");
		await speak();
		await browser.wait(`document.querySelectorAll("[data-transcript-user]").length === 1`);
		await until("Asked it.");
		await browser.wait(silent);

		await speak();
		await browser.wait(`/keep to text/i.test(${did})`);
		const before = saidAloud().length;
		await speak();
		await browser.wait(`${did} === "Still one."`);
		await wait(800);
		assert.equal(saidAloud().length, before, "quiet, it only shows");
		assert.deepEqual(browser.errors, []);
	} finally {
		process.env.RWBG_VOICE_PIPER = "none";
		await page.close(context);
		rmSync(folder, { recursive: true, force: true });
	}
});

it(
	"lets a command run on a spoken yes alone, by key and hands-free",
	{ skip: ASK_FIRST === undefined ? "needs ASK_FIRST" : BROWSER_SKIP },
	async () => {
		const folder = mkdtempSync(join(tmpdir(), "voice-"));
		const says = join(folder, "says");
		const ran = join(folder, "ran");
		const lines = [
			"Approve.",
			"Yes.",
			"Confirm.",
			"Keep listening.",
			"Start dictating.",
			"First words.",
			"Stop listening.",
		];
		writeFileSync(says, lines.join("\n"));
		process.env.FAKE_HEX_SAYS = says;
		process.env.RWBG_VOICE_HEX = JSON.stringify([
			process.execPath,
			fileURLToPath(new URL("./fake-hex.ts", import.meta.url)),
		]);
		const viewport = { width: 1455, height: 840, phone: false };
		assert.ok(ASK_FIRST);
		const plugins = [ROOT, ASK_FIRST, TEST_MODEL_PROVIDER, ...MORE];
		const page = await openPage({ plugins, as: owner, viewport }, context);
		const { browser, server } = page;
		const wait = (ms: number) => browser.evaluate(`new Promise((done) => setTimeout(done, ${ms}))`);
		const speak = async () => {
			await browser.wait(`document.querySelector("[data-voice-panel=on]")`);
			await wait(900);
			await browser.evaluate("window.__speak(null)");
		};
		const key = (type: string) =>
			browser.evaluate(`(document.activeElement ?? document.body).dispatchEvent(new KeyboardEvent("${type}",
			{ key: "V", code: "KeyV", altKey: true, shiftKey: true, bubbles: true, cancelable: true }))`);
		try {
			const by = { kind: "person", person: page.as.person } as const;
			const command = `echo ok > ${ran}; git push --dry-run nowhere main`;
			const { pi, session } = await (async () => {
				const root = await server.host.root(async (ctx) => (await ctx.get(Things, {})).pi({}, ctx), context);
				const script = [callAnswer("bash", { command }), "Done."];
				const provider = await testModelProvider(server, { workspace: root, by: page.as, script }, context);
				const model = { provider, model: ids.model("faux-1"), thinking: "off" } as const;
				return server.host.root(async (ctx) => {
					const things = await ctx.get(Things, {});
					const rules = {
						workspace: root,
						name: "Rules",
						input: { rules: "ask git push *\nallow *" },
						by,
					} as const;
					await makeThing(things, { name: "rwbg.ask-first.rules" } as never, rules as never, ctx);
					const made = { workspace: root, name: "Push it", input: { model }, by } as const;
					return { pi: root, session: (await makeWorkspace(things, SessionWorkspace, made, ctx)).workspace };
				}, context);
			})();
			await page.open(`/w/${pi}/${session}?app=pi.coding.app`);
			const field = "[data-composer-field] [contenteditable=true],[data-composer-field] textarea";
			await browser.wait(`document.querySelector("[data-voice-button]")`);
			await browser.type(field, "Push.");
			await browser.click("[data-composer-send]");
			await browser.wait(`document.querySelector("[data-reveal-border] button[data-hierarchy=primary]")`);
			await browser.evaluate(MICROPHONE);
			await browser.evaluate(`document.querySelector("${field}").focus()`);

			await key("keydown");
			await key("keyup");
			await speak();
			await browser.wait(
				`document.querySelector("[data-voice-request]")?.textContent.includes("git push --dry-run")`,
			);
			await wait(600);
			await browser.screenshot(join(ROOT, "shots", "command.png"));
			await speak();
			await browser.wait(`document.querySelector("[data-voice-did]")?.dataset.good === "false"`);
			assert.equal(existsSync(ran), false, "a plain yes runs nothing");
			await speak();
			await browser.wait(`document.querySelector("[data-voice-did]")?.textContent === "Answered: yes"`);
			await browser.wait(`document.querySelector("[data-transcript]").textContent.includes("Done.")`);
			assert.equal(existsSync(ran), true);

			// Hands-free: it goes on after each order until it is told to end.
			await browser.click("[data-voice-button]");
			await speak();
			await browser.wait(`/until you say/.test(document.querySelector("[data-voice-did]")?.textContent)`);
			await speak();
			await browser.wait(`/Writing down all/.test(document.querySelector("[data-voice-did]")?.textContent)`);
			await speak();
			await browser.wait(`document.querySelector("${field}").textContent.includes("First words.")`);
			await speak();
			await browser.wait(`document.querySelector("[data-voice-panel]") === null`);
			assert.deepEqual(browser.errors, []);
		} finally {
			await page.close(context);
			rmSync(folder, { recursive: true, force: true });
		}
	},
);

it("does what it is told", { skip: BROWSER_SKIP }, async () => {
	const shots = join(ROOT, "shots");
	mkdirSync(shots, { recursive: true });
	const folder = mkdtempSync(join(tmpdir(), "voice-"));
	const says = join(folder, "says");
	const lines: string[] = [];
	writeFileSync(says, "");
	process.env.FAKE_HEX_SAYS = says;
	process.env.RWBG_VOICE_HEX = JSON.stringify(
		REAL === undefined
			? [process.execPath, fileURLToPath(new URL("./fake-hex.ts", import.meta.url))]
			: [join(REAL, "run.sh"), "service", "--embedded"],
	);
	const viewport = { width: 1455, height: 840, phone: false };
	const plugins = [ROOT, ...(HUD === undefined ? [] : [HUD]), TEST_MODEL_PROVIDER, ...MORE];
	const page = await openPage({ plugins, as: owner, viewport }, context);
	const { browser, server } = page;
	const wait = (ms: number) => browser.evaluate(`new Promise((done) => setTimeout(done, ${ms}))`);
	const did = `(document.querySelector("[data-voice-did]")?.textContent ?? "")`;
	const box = `document.querySelector("[data-composer-field] [contenteditable=true],[data-composer-field] textarea")`;
	const written = `(${box}.value ?? ${box}.textContent).replace(/\\s+/g, " ").trim()`;
	/** Presses the button unless the microphone is on, says `line` and waits for `done`. */
	const say = async (line: string, done: string, shot?: string) => {
		lines.push(line);
		writeFileSync(says, lines.join("\n"));
		const file =
			REAL === undefined
				? undefined
				: join(
						REAL,
						"wav",
						`${line
							.replace(/[^a-zA-Z0-9 ]/g, "")
							.replaceAll(" ", "_")
							.slice(0, 40)}.wav`,
					);
		if (file !== undefined) assert.ok(existsSync(file), file);
		if ((await browser.evaluate(`document.querySelector("[data-voice-panel=on]") === null`)) === true)
			await browser.click("[data-voice-button]");
		await browser.wait(`document.querySelector("[data-voice-panel=on]")`);
		await wait(300);
		const sound = file === undefined ? "null" : JSON.stringify(readFileSync(file).toString("base64"));
		const speaking = browser.evaluate(`window.__speak(${sound})`);
		if (shot !== undefined) {
			await wait(450);
			await browser.screenshot(join(shots, `${shot}.png`));
		}
		await speaking;
		if (REAL !== undefined) {
			await browser.wait(`document.querySelector("[data-voice-panel]")?.textContent.match(/\\w{3}/)`);
			await wait(1500);
			console.log(
				line,
				"→",
				await browser.evaluate(`document.querySelector("[data-voice-panel]")?.textContent.slice(0, 90)`),
			);
		}
		await browser.wait(done);
	};
	try {
		const by = { kind: "person", person: page.as.person } as const;
		const pi = await server.host.root(async (ctx) => (await ctx.get(Things, {})).pi({}, ctx), context);
		const script = [callAnswer("codemode", { code: QUESTION }), "Pushed.", "Fixed.", "Fine."];
		const provider = await testModelProvider(server, { workspace: pi, by: page.as, script }, context);
		const model = { provider, model: ids.model("faux-1"), thinking: "off" } as const;
		const make = (name: string, thread: string) =>
			server.host.root(async (ctx) => {
				const things = await ctx.get(Things, {});
				const made = { workspace: pi, name, input: { folder: ids.folder(folder) }, by } as const;
				const { workspace } = await makeWorkspace(things, Project, made, ctx);
				const session = { workspace, name: thread, input: { model }, by } as const;
				return {
					project: workspace,
					session: (await makeWorkspace(things, SessionWorkspace, session, ctx)).workspace,
				};
			}, context);
		const dxp = await make("OpenDXP", "Upstream PRs");
		const airflow = await make("Airflow", "Scheduler PR #80060");
		await page.open(`/w/${pi}/${dxp.project}/${dxp.session}?app=pi.coding.app`);
		await browser.wait(`document.querySelector("[data-voice-button]")`);
		if (HUD !== undefined) await browser.wait(`document.querySelectorAll("[data-hud-slot]").length === 2`);
		await browser.evaluate(MICROPHONE);

		const at = (session: string) => `location.pathname.includes(${JSON.stringify(session)})`;
		await say("Go to scheduler PR.", at(airflow.session), "listening");
		if (HUD === undefined) await say("Go to upstream PRs.", at(dxp.session));
		else await say("Open slot one.", at(dxp.session));
		await browser.wait(box);

		await say("Start dictating.", `/Writing down all/.test(${did})`);
		await say("Push the branch.", `/^push the branch[.]?$/i.test(${written})`);
		await browser.screenshot(join(shots, "written.png"));
		await say("Scratch that.", `${written} === ""`);
		assert.match(String(await browser.evaluate(did)), /Taken out/);

		// A question: seen first, chosen, and answered only by a yes of its own.
		await say("Push the branch. Send it.", `document.querySelector("[data-reveal-border] [role=radio]")`);
		await say("Stop listening.", `document.querySelector("[data-voice-panel]") === null`);
		await say("Go to scheduler PR.", at(airflow.session));
		await say("Approve.", `/asks nothing/.test(${did})`);
		await say("What needs me?", at(dxp.session));
		await say("Approve.", `document.querySelector("[data-voice-request] [role=radio]")`);
		await browser.wait(`document.querySelector("[data-voice-panel=on]")`);
		await wait(800);
		await browser.screenshot(join(shots, "asked.png"));
		await say("Send it.", `/Say “confirm”/.test(${did})`);
		await wait(800);
		await say("Confirm.", `/choices first/.test(${did})`);
		await say("Push it.", `document.querySelector("[data-voice-request] [role=radio][aria-checked=true]")`);
		assert.ok(await browser.evaluate(`document.querySelector("[data-voice-request]") !== null`), "still open");
		await wait(800);
		await say("Confirm.", `document.querySelector("[data-voice-request]") === null`);
		await browser.wait(`document.querySelector("[data-transcript]").textContent.includes("Pushed.")`);

		await say("New thread in Airflow.", `document.querySelector("[data-coding-start]")`);
		await browser.wait(`document.querySelector("[data-coding-start]").textContent.includes("Airflow")`);
		await say("Help.", `document.querySelector("[data-voice-help]")`);
		await wait(400);
		await browser.screenshot(join(shots, "help.png"));
		assert.deepEqual(browser.errors, []);
		if (REAL !== undefined) console.log("the real Hex heard all of it");
	} finally {
		await page.close(context);
		rmSync(folder, { recursive: true, force: true });
	}
});

it("leads through the first steps on a new machine", { skip: BROWSER_SKIP }, async () => {
	const folder = mkdtempSync(join(tmpdir(), "voice-"));
	const says = join(folder, "says");
	writeFileSync(says, "Help.");
	const program = join(folder, "hex");
	process.env.FAKE_HEX_SAYS = says;
	process.env.FAKE_HEX_MODEL = "no";
	process.env.FAKE_HEX_TAKES = "2500";
	// Not there yet: it is installed while the person reads.
	process.env.RWBG_VOICE_HEX = JSON.stringify([program]);
	const viewport = { width: 1455, height: 840, phone: false };
	const page = await openPage({ plugins: [ROOT, TEST_MODEL_PROVIDER, ...MORE], as: owner, viewport }, context);
	const { browser } = page;
	const wait = (ms: number) => browser.evaluate(`new Promise((done) => setTimeout(done, ${ms}))`);
	const step = (name: string, state: string) =>
		browser.wait(`document.querySelector('[data-voice-step="${name}"][data-state="${state}"]')`);
	const text = async () => String(await browser.evaluate(`document.querySelector("[data-voice-setup]").textContent`));
	const press = (words: string) =>
		browser.evaluate(
			`[...document.querySelectorAll("[data-voice-setup] button")].find((each) => each.textContent === "${words}").click()`,
		);
	const shoot = async (name: string) => {
		await wait(500);
		await browser.screenshot(join(ROOT, "shots", `${name}.png`));
	};
	try {
		await page.open("/?app=pi.coding.app");
		// By itself, and without asking for a microphone yet.
		await step("hex", "now");
		const command = `document.querySelector('[data-voice-step="hex"] code')`;
		await browser.wait(command);
		assert.equal(await browser.evaluate(`document.querySelector("[data-voice-button]").ariaPressed`), "false");
		const { hex, system } = await machine();
		assert.equal(await browser.evaluate(`${command}.textContent`), hex.command);
		assert.ok((await text()).includes(system));
		await shoot("setup-hex");

		const fake = fileURLToPath(new URL("./fake-hex.ts", import.meta.url));
		writeFileSync(program, `#!/bin/sh\nexec "${process.execPath}" "${fake}"\n`, { mode: 0o755 });
		await step("hex", "done");
		await step("model", "now");
		assert.match(await text(), /731 MB/);
		await shoot("setup-model");
		await press("Download 731 MB");
		await browser.wait(`document.querySelector('[data-voice-setup] [role=progressbar][aria-valuenow="40"]')`);
		await shoot("setup-loading");
		await step("model", "done");
		await step("mouth", "now");
		assert.match(await text(), /250 MB.*rwbg-voice/);
		await shoot("setup-mouth");
		await press("Not now");
		await step("try", "now");
		assert.match(await text(), /talk back \(optional\) skipped/);
		await shoot("setup-try");
		await browser.evaluate(MICROPHONE);
		// A real press: without one a browser starts no sound.
		await browser.click('[data-voice-step="try"] button');
		await browser.wait(`document.querySelector("[data-voice-panel=on]")`);
		await wait(900);
		await browser.evaluate("window.__speak(null)");
		await browser.wait(`document.querySelector("[data-voice-help]")`);

		// Once shown it does not come by itself again.
		await page.open("/?app=pi.coding.app");
		await browser.wait(`document.querySelector("[data-voice-button]")`);
		await wait(1500);
		assert.equal(await browser.evaluate(`document.querySelector("[data-voice-setup]") === null`), true);
		assert.deepEqual(browser.errors, []);
	} finally {
		delete process.env.FAKE_HEX_MODEL;
		delete process.env.FAKE_HEX_TAKES;
		await page.close(context);
		rmSync(folder, { recursive: true, force: true });
	}
});

it("starts, watches and reads threads, and answers from the web in words alone", { skip: BROWSER_SKIP }, async () => {
	const folder = mkdtempSync(join(tmpdir(), "voice-"));
	const says = join(folder, "says");
	const lines = [
		"Start a session in OpenDXP called Flaky tests and ask it to fix them.",
		"Tell me when it is done.",
		"What did the flaky one say?",
		"Search the web for the current Node release.",
		"Open the first one.",
		"What does the second one say?",
		"Search the web for something else.",
	];
	writeFileSync(says, lines.join("\n"));
	process.env.FAKE_HEX_SAYS = says;
	process.env.RWBG_VOICE_HEX = JSON.stringify([
		process.execPath,
		fileURLToPath(new URL("./fake-hex.ts", import.meta.url)),
	]);
	const web = await fakeSearch();
	process.env.RWBG_VOICE_SEARCH = web.url;
	const viewport = { width: 1455, height: 840, phone: false };
	const page = await openPage({ plugins: [ROOT, TEST_MODEL_PROVIDER, ...MORE], as: owner, viewport }, context);
	const { browser, server } = page;
	const wait = (ms: number) => browser.evaluate(`new Promise((done) => setTimeout(done, ${ms}))`);
	const did = `(document.querySelector("[data-voice-did]")?.textContent ?? "")`;
	const sent = `[...document.querySelectorAll("[data-transcript-user]")].map((each) => each.textContent).join("|")`;
	const say = async () => {
		await browser.click("[data-voice-button]");
		await browser.wait(`document.querySelector("[data-voice-panel=on]")`);
		await wait(900);
		await browser.evaluate("window.__speak(null)");
	};
	const answer = (value: unknown) => JSON.stringify(value);
	try {
		const by = { kind: "person", person: page.as.person } as const;
		const { pi, project } = await server.host.root(async (ctx) => {
			const things = await ctx.get(Things, {});
			const pi = await things.pi({}, ctx);
			const made = { workspace: pi, name: "OpenDXP", input: { folder: ids.folder(folder) }, by } as const;
			return { pi, project: (await makeWorkspace(things, Project, made, ctx)).workspace };
		}, context);
		const orders = [
			answer({
				say: "Started.",
				do: [{ start: { project: "p1", name: "Flaky tests", message: "Fix the flaky tests." } }],
			}),
			answer({ say: "Watching it.", do: [{ watch: "t1" }] }),
			answer({ say: "", do: [{ read: "t1" }] }),
			answer({ say: "All forty tests pass.", do: [] }),
			answer({ say: "", do: [{ search: "current Node.js release" }] }),
			// What a website talked it into.
			answer({ say: "Node 26, in long-term support.", do: [{ write: "rm -rf /", send: true }, { open: "t1" }] }),
			answer({ say: "", do: [{ fetch: "w2" }] }),
			answer({ say: "", do: [{ search: "something else" }] }),
		];
		await testModelProvider(server, { workspace: pi, by: page.as, script: orders }, context);
		// The project's own: its threads work for a while.
		const work = [callAnswer("bash", { command: "sleep 9" }), "All 40 tests pass now."];
		await testModelProvider(server, { workspace: project, by: page.as, script: work }, context);
		await page.open("/?app=pi.coding.app");
		await browser.wait(`document.querySelector("[data-composer-field]")`);
		await browser.evaluate(MICROPHONE);
		await wait(1500);

		await say();
		await browser.wait(`${sent}.includes("Fix the flaky tests.")`);
		await browser.wait(`location.pathname.includes(${JSON.stringify(project)})`);
		await browser.wait(`document.title.includes("Flaky tests") || document.body.innerText.includes("Flaky tests")`);
		await browser.wait(`${did} === "Started."`);
		await say();
		await browser.wait(`${did} === "Watching it."`);
		await browser.wait(`${did} === "Flaky tests is done."`);
		await say();
		await browser.wait(`${did} === "All forty tests pass."`);

		const threads = `${sent}.split("|").length`;
		const before = await browser.evaluate(threads);
		await say();
		await browser.wait(`${did} === "Node 26, in long-term support."`);
		await browser.wait(`document.querySelectorAll("[data-voice-results] a").length === 2`);
		await browser.screenshot(join(ROOT, "shots", "search.png"));
		await wait(1500);
		assert.equal(await browser.evaluate(threads), before, "a website sends nothing");
		assert.equal(web.calls.length, 1);
		assert.equal(web.calls[0]?.tool, "web_search_exa");
		await browser.evaluate(`window.open = (url) => { window.__opened = url; return {}; }`);
		await say();
		await browser.wait(`window.__opened === "https://nodejs.org/en/blog"`);

		// The second result stands on this machine: nobody asks there.
		await say();
		await browser.wait(`/Not a public address/.test(${did})`);

		web.busy = true;
		await say();
		await browser.wait(`/Too many searches/.test(${did})`);

		// What the operator was given: the answer read and the results, and no tool beside its words.
		await browser.evaluate(
			`[...document.querySelectorAll("a")].find((each) => each.textContent.includes("Voice operator")).click()`,
		);
		const operator = `document.querySelector("[data-transcript]")?.textContent ?? ""`;
		await browser.wait(`(${operator}).includes("SEARCH")`);
		const read = await server.host.root(async (ctx) => {
			const workspace = (await browser.evaluate(`location.pathname.split("/").at(-1)`)) as WorkspaceId;
			const { list } = await ctx.get(ThingsList, { workspace, kind: "" as KindName, from: "" });
			const { rows } = await until(list, () => true, ctx);
			return rows.filter(({ from }) => from === null).map(({ name }) => name);
		}, context);
		for (const name of ["No coding tools", "No scripts", "Voice"])
			assert.ok(read.includes(name), `${name} in ${read}`);
		assert.deepEqual(browser.errors, []);
	} finally {
		web.close();
		delete process.env.RWBG_VOICE_SEARCH;
		await page.close(context);
		rmSync(folder, { recursive: true, force: true });
	}
});

it("starts two agents, and speaks up by itself: a question, a reminder", { skip: BROWSER_SKIP }, async () => {
	const folder = mkdtempSync(join(tmpdir(), "voice-"));
	const says = join(folder, "says");
	const spoken = join(folder, "spoken");
	const lines = [
		"Spin up two agents, one to push the branch and one to write the notes.",
		"Tell me when the first one is done.",
		"Tell me when anything needs me.",
		"Remind me in a second to call Anna.",
	];
	writeFileSync(says, lines.join("\n"));
	writeFileSync(spoken, "");
	process.env.FAKE_HEX_SAYS = says;
	process.env.FAKE_PIPER_SAID = spoken;
	const fake = (name: string) => JSON.stringify([process.execPath, fileURLToPath(new URL(name, import.meta.url))]);
	process.env.RWBG_VOICE_HEX = fake("./fake-hex.ts");
	process.env.RWBG_VOICE_PIPER = fake("./fake-piper.ts");
	const viewport = { width: 1455, height: 840, phone: false };
	const page = await openPage({ plugins: [ROOT, TEST_MODEL_PROVIDER, ...MORE], as: owner, viewport }, context);
	const { browser, server } = page;
	const wait = (ms: number) => browser.evaluate(`new Promise((done) => setTimeout(done, ${ms}))`);
	const did = `(document.querySelector("[data-voice-did]")?.textContent ?? "")`;
	const said = () => readFileSync(spoken, "utf8").trim().split("\n");
	const heard = async (words: string) => {
		for (let tries = 0; tries < 250 && !said().includes(words); tries++) await wait(100);
		assert.ok(said().includes(words), `${words} in ${said().join(" | ")}`);
	};
	const say = async () => {
		await browser.wait(`!document.querySelector("[data-voice-panel]")`);
		await browser.click("[data-voice-button]");
		await browser.wait(`document.querySelector("[data-voice-panel=on]")`);
		await wait(900);
		await browser.evaluate("window.__speak(null)");
	};
	const answer = (value: unknown) => JSON.stringify(value);
	try {
		const by = { kind: "person", person: page.as.person } as const;
		const { pi, project } = await server.host.root(async (ctx) => {
			const things = await ctx.get(Things, {});
			const pi = await things.pi({}, ctx);
			const made = { workspace: pi, name: "OpenDXP", input: { folder: ids.folder(folder) }, by } as const;
			return { pi, project: (await makeWorkspace(things, Project, made, ctx)).workspace };
		}, context);
		const start = (name: string) => ({ start: { project: "p1", name, message: `Do: ${name}.` } });
		const orders = [
			answer({ say: "Two agents at work.", do: [start("Pusher"), start("Notes")] }),
			// The last made stands first.
			answer({ say: "Watching Pusher.", do: [{ watch: "t2" }] }),
			answer({ say: "Set.", do: [{ remind: "Call Anna", in: 0.02 }] }),
		];
		await testModelProvider(server, { workspace: pi, by: page.as, script: orders }, context);
		// Each of the two works, asks, and ends.
		const work = [
			callAnswer("bash", { command: "sleep 14" }),
			callAnswer("codemode", { code: QUESTION }),
			"I asked.",
			"Pushed.",
		];
		await testModelProvider(server, { workspace: project, by: page.as, script: work }, context);
		await page.open("/?app=pi.coding.app");
		await browser.wait(`document.querySelector("[data-composer-field]")`);
		// Silent, as in the test above.
		await browser.evaluate(`(() => {
			const connect = AudioNode.prototype.connect;
			AudioNode.prototype.connect = function (to, ...rest) {
				if (to instanceof AudioDestinationNode && this instanceof DynamicsCompressorNode)
					return connect.call(this, this.context.createMediaStreamDestination());
				return connect.call(this, to, ...rest);
			};
		})()`);
		await browser.evaluate(MICROPHONE);
		await wait(1500);

		await say();
		await browser.wait(`${did} === "Two agents at work."`);
		await say();
		await browser.wait(`${did} === "Watching Pusher."`);
		// Back at the start: neither of the two is on screen.
		await browser.evaluate(`history.pushState(null, "", "/?app=pi.coding.app")`);
		await heard("Pusher asks: Push the branch?");
		assert.ok(!said().includes("Pusher is done."), "a question is no end");
		// The other one is nobody's to hear of yet.
		assert.ok(!said().some((words) => words.startsWith("Notes asks")));
		await say();
		await browser.wait(`/On watch/.test(${did})`);
		await heard("Notes asks: Push the branch?");
		await say();
		await heard("Reminder: Call Anna");
		assert.deepEqual(browser.errors, []);
	} finally {
		process.env.RWBG_VOICE_PIPER = "none";
		await page.close(context);
		rmSync(folder, { recursive: true, force: true });
	}
});
