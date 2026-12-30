import assert from "node:assert/strict";
import { chmodSync, mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { it } from "node:test";
import { Hex } from "../hex.ts";
import { type Facts, machine, placesOf, waysOf } from "../systems.ts";

const on = (release: string, more: Partial<Facts> = {}) =>
	waysOf({ platform: "linux", arch: "x64", release, has: () => false, avx2: true, ...more });
const has = (name: string) => (program: string) => program === name;
const SCRIPT = "curl -fsSL https://anoma.ly/hex/install-linux.sh | sh";

it("gives each system its own way", () => {
	const omarchy = on('NAME="Omarchy"\nPRETTY_NAME="Omarchy"\nID=omarchy\nID_LIKE=arch\n');
	assert.deepEqual(omarchy, {
		system: "Omarchy",
		hex: { command: "sudo pacman -S hex-bin" },
		uv: { command: "sudo pacman -S uv" },
	});
	const arch = 'PRETTY_NAME="Arch Linux"\nID=arch\n';
	assert.equal(on(arch, { has: has("paru") }).hex.command, "paru -S hex-bin");
	// hex-bin is in no repository of Arch's own: without a helper pacman would find nothing.
	assert.equal(on(arch).hex.command, SCRIPT);
	const ubuntu = on('PRETTY_NAME="Ubuntu 26.04 LTS"\nID=ubuntu\nID_LIKE=debian\n');
	assert.deepEqual([ubuntu.system, ubuntu.hex.command], ["Ubuntu 26.04 LTS", SCRIPT]);
	assert.match(on("ID=nixos\n").hex.command ?? "", /^nix profile add/);
	const mac = { platform: "darwin", arch: "arm64" };
	assert.match(on("", { ...mac, has: has("brew") }).hex.command ?? "", /^brew install --cask/);
	assert.match(on("", mac).hex.link ?? "", /macos-arm64-dmg$/);
	assert.match(on("", { platform: "win32" }).hex.link ?? "", /windows-x64-setup$/);
});

it("says so where Hex has no build", () => {
	assert.deepEqual(on("ID=ubuntu\n", { avx2: false }).hex, {});
	assert.deepEqual(on("ID=ubuntu\n", { arch: "riscv64" }).hex, {});
	assert.deepEqual(on("", { platform: "darwin", arch: "x64" }).hex, {});
	assert.deepEqual(on("ID=ubuntu\n", { arch: "arm64", avx2: false }).hex, { command: SCRIPT });
});

it("knows this machine", async () => {
	const { host, system } = await machine();
	assert.ok(host !== "" && system !== "");
});

/** A home with programs in it: each by its folder and its shell script. */
function home(programs: Readonly<Record<string, string>>): string {
	const folder = mkdtempSync(join(tmpdir(), "voice-home-"));
	for (const [file, script] of Object.entries(programs)) {
		const at = join(folder, file);
		mkdirSync(join(at, ".."), { recursive: true });
		writeFileSync(at, `#!/bin/sh\n${script}\n`);
		chmodSync(at, 0o755);
	}
	return folder;
}

it("finds what an installer put in the home, whatever the path says", async () => {
	const folder = home({ ".local/bin/only-here": "true", "bin/only-here": "true" });
	const found = await placesOf("only-here", { HOME: folder, PATH: join(folder, "bin") });
	assert.deepEqual(found, [join(folder, "bin/only-here"), join(folder, ".local/bin/only-here")]);
	assert.deepEqual(await placesOf("only-here", { HOME: "/nowhere", PATH: "" }), []);
});

it("tells another hex from a Hex that does not start", async () => {
	const folder = home({
		dump: 'echo "00000000: 7f45"',
		broken: '[ "$1" = --help ] && echo "hex dictation start"; exit 1',
	});
	const status = async (file: string) => (await new Hex([join(folder, file), "service"]).status()).kind;
	assert.equal(await status("dump"), "other");
	assert.equal(await status("broken"), "failed");
	assert.equal(await status("nothing"), "missing");
});
