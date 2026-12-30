// The operator's session on a real server: what it is given, and that an older one is brought up to it.
import assert from "node:assert/strict";
import { it } from "node:test";
import { fileURLToPath } from "node:url";
import {
	BACKGROUND_CONTEXT as context,
	type KindName,
	ThingsList,
	until,
	type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { InstructionsKind } from "@earendil-works/pi-roam/v1/prompt";
import { makeThing, Things } from "@earendil-works/pi-roam/v1/server";
import { owner, testServer } from "@earendil-works/pi-roam/v1/testing";
import { Speech } from "../contract.ts";
import { OPERATOR_PROMPT } from "../operator-prompt.ts";
import { OperatorStore } from "../server.ts";

it("brings an older operator up to date in place, and leaves a current one alone", async () => {
	const t = await testServer({ plugins: [fileURLToPath(new URL("../", import.meta.url))] }, context);
	try {
		const me = await owner(t, context);
		const { person } = me;
		const operator = async () => {
			const client = await t.client(me, context);
			return client.root(async (ctx) => (await (await ctx.get(Speech, {})).operator({}, ctx)).session, context);
		};
		const given = (workspace: WorkspaceId) =>
			t.host.root(async (ctx) => {
				const { list } = await ctx.get(ThingsList, { workspace, kind: "" as KindName, from: "" });
				const { rows } = await until(list, () => true, ctx);
				const own = rows.filter(({ from, name }) => from === null && /^(No |Voice)/.test(name));
				const told = own.find(({ kind }) => kind === InstructionsKind.name);
				assert.ok(told);
				const text = await ctx.get(InstructionsKind.contract, { workspace, thing: told.thing as never });
				assert.ok(text.text);
				return {
					names: own.map(({ name }) => name).sort(),
					things: own.map(({ thing }) => thing).sort(),
					text: await until(text.text, () => true, ctx),
				};
			}, context);
		const session = await operator();
		const first = await given(session);
		assert.deepEqual(first.names, ["No coding tools", "No scripts", "Voice"]);
		assert.equal(first.text, OPERATOR_PROMPT);
		assert.equal(await operator(), session);
		assert.deepEqual((await given(session)).things, first.things, "nothing made anew");

		// As one from an earlier version: other words, and more of them than one.
		await t.host.root(async (ctx) => {
			const by = { kind: "person", person } as const;
			const things = await ctx.get(Things, {});
			const old = { workspace: session, name: "Voice", input: { text: "Old words." }, by };
			await makeThing(things, InstructionsKind, old, ctx);
			await (await ctx.get(OperatorStore, {})).keep({ person, session, version: "older" }, ctx);
		}, context);
		assert.equal(await operator(), session, "its talk so far stays");
		const now = await given(session);
		assert.deepEqual(now.names, first.names);
		assert.equal(now.text, OPERATOR_PROMPT);
	} finally {
		await t.close(context);
	}
});
