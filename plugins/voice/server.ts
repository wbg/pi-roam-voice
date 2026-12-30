import { createHash } from "node:crypto";
import {
	allow,
	type Ctx,
	constant,
	defineFacet,
	deny,
	invalid,
	method,
	obj,
	opt,
	PersonId,
	type PiRoamPrincipal,
	str,
	ThingsList,
	until,
	WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { CodemodeKind } from "@earendil-works/pi-roam/v1/harness";
import { InstructionsKind } from "@earendil-works/pi-roam/v1/prompt";
import { makeThing, makeWorkspace, ServerRuntime, serveSelections, Things } from "@earendil-works/pi-roam/v1/server";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { CODING_SWITCHES, CodingToolsKind } from "@earendil-works/pi-roam/v1/tools";
import { LONGEST_MS, OPERATOR_NAME, Projects, RATE, Sessions, Speech } from "./contract.ts";
import { Hex } from "./hex.ts";
import { Mouth } from "./mouth.ts";
import { OPERATOR_PROMPT } from "./operator-prompt.ts";
import { voicePlugin } from "./plugin.ts";
import { searchWeb } from "./search.ts";
import { machine } from "./systems.ts";
import { readPage } from "./webpage.ts";

const LONGEST_BYTES = (LONGEST_MS / 1000 + 5) * RATE * 2;
/** Recordings a person may have open: more are ones their page left behind, the oldest going first. */
const OPEN = 4;

/** Each person's operator session. */
const Operators = voicePlugin.table("operators", {
	version: 1,
	columns: { person: PersonId, session: WorkspaceId },
	key: ["person"],
});

/** What each person's operator session was last given (`VERSION`); no row for one from before this was kept. */
const Equipped = voicePlugin.table("operators-equipped", {
	version: 1,
	columns: { person: PersonId, version: str() },
	key: ["person"],
});

/** Changes with what an operator session is given: its text, or (the number) the tools it goes without. */
const VERSION = createHash("sha256").update(`2 ${OPERATOR_PROMPT}`).digest("hex").slice(0, 16);

/** Keeps `Operators`. It checks no caller: `Speech` does. */
export const OperatorStore = voicePlugin.local("operator-store", {
	version: 1,
	params: {},
	members: {
		of: method(obj({ person: PersonId }), obj({ session: opt(WorkspaceId), version: opt(str()) })),
		keep: method(obj({ person: PersonId, session: WorkspaceId, version: str() })),
	},
});

export default defineFacet((host) => {
	const hex = new Hex();
	const mouth = new Mouth();
	serveSelections(host, [Sessions, Projects]);
	host.serve(OperatorStore, (_params, self) => {
		const operators = self.table(Operators);
		const equipped = self.table(Equipped);
		return {
			of: ({ person }, ctx) =>
				self.tx(async (tx) => {
					const row = await tx.get(operators, { person });
					const given = await tx.get(equipped, { person });
					if (row === undefined) return {};
					return { session: row.session, ...(given === undefined ? {} : { version: given.version }) };
				}, ctx),
			keep: ({ person, session, version }, ctx) =>
				self.tx(async (tx) => {
					tx.put(operators, { person, session });
					tx.put(equipped, { person, version });
					return null;
				}, ctx),
		};
	});
	host.serve(
		Speech,
		(_params, _principal, { person }, self) => {
			const things = self.get(Things, {});
			const store = self.get(OperatorStore, {});
			const runtime = self.registry(ServerRuntime);
			/**
			 * Gives an operator session what it works with, in place of what it had. It reads what others wrote, so it gets no
			 * shell, no files and no scripts, and with those none of the tools a session has from above it (an MCP server's among
			 * them): its steps go through the person's page alone.
			 */
			const equip = async (workspace: WorkspaceId, context: Ctx<PiRoamPrincipal>) => {
				const by = { kind: "person", person } as const;
				await runtime.value.host.root(async (ctx) => {
					for (const { name: kind } of [InstructionsKind, CodingToolsKind, CodemodeKind]) {
						const { list } = await ctx.get(ThingsList, { workspace, kind, from: "" });
						const { rows } = await until(list, () => true, ctx);
						for (const { thing, from } of rows) if (from === null) await things.remove({ thing }, ctx);
					}
				}, context);
				const coding = { disabled: [...CODING_SWITCHES] };
				await makeThing(
					things,
					CodingToolsKind,
					{ workspace, name: "No coding tools", input: coding, by },
					context,
				);
				const scripts = { enabled: false };
				await makeThing(things, CodemodeKind, { workspace, name: "No scripts", input: scripts, by }, context);
				const told = { text: OPERATOR_PROMPT };
				await makeThing(things, InstructionsKind, { workspace, name: "Voice", input: told, by }, context);
			};
			const recordings = new Map<string, Buffer[]>();
			return {
				status: () => hex.status(),
				machine: () => machine(),
				wake: () => hex.wake(),
				download: () => hex.download(),
				mouth: () => mouth.status(),
				fetchMouth: () => mouth.fetch(),
				say: async ({ text }) => {
					const { rate, samples } = await mouth.say(text);
					return { rate, audio: samples.toString("base64") };
				},
				search: ({ query }) => searchWeb(query),
				webpage: ({ url }) => readPage(url),
				operator: async ({ model }, ctx) => {
					const { session, version } = await store.of({ person }, ctx);
					if (session !== undefined) {
						// Deleted, it has no row; archived, it answers nobody: either way a new one takes its place.
						const [found] = await things.archivedOf({ workspaces: [session] }, ctx);
						if (found?.archived === false) {
							if (version !== VERSION) {
								await equip(session, ctx);
								await store.keep({ person, session, version: VERSION }, ctx);
							}
							return { session };
						}
					}
					const by = { kind: "person", person } as const;
					const { workspace } = await makeWorkspace(
						things,
						SessionWorkspace,
						{
							workspace: await things.pi({}, ctx),
							name: OPERATOR_NAME,
							input: { shared: false, ...(model === undefined ? {} : { model }) },
							by,
						},
						ctx,
					);
					await equip(workspace, ctx);
					await store.keep({ person, session: workspace, version: VERSION }, ctx);
					return { session: workspace };
				},
				hear: async ({ id, audio, last }) => {
					const pieces = recordings.get(id) ?? [];
					pieces.push(Buffer.from(audio, "base64"));
					recordings.set(id, pieces);
					for (const old of recordings.keys()) if (recordings.size > OPEN) recordings.delete(old);
					const bytes = pieces.reduce((sum, { length }) => sum + length, 0);
					if (bytes > LONGEST_BYTES) {
						recordings.delete(id);
						throw invalid("args", "voice: this recording is too long");
					}
					if (!last) return { text: "" };
					recordings.delete(id);
					return { text: bytes === 0 ? "" : await hex.transcribe(Buffer.concat(pieces)) };
				},
			};
		},
		{
			admit: (_params, principal) =>
				constant(principal.kind === "person" ? allow({ person: principal.person }) : deny("voice: people only")),
		},
	);
});
