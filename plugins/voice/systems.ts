// How Hex and uv are installed on the machine Pi runs on: the way each project itself gives for that system. Shown for a
// person to run; nothing here installs anything.
import { constants } from "node:fs";
import { access, readFile } from "node:fs/promises";
import { homedir, hostname } from "node:os";
import { delimiter, join } from "node:path";

/** A command for a terminal, or a page to download from; neither: there is none for this machine. */
export type Way = { readonly command?: string; readonly link?: string };

export type Machine = {
	readonly host: string;
	/** What the system calls itself: "Omarchy", "Ubuntu 26.04 LTS", "macOS". */
	readonly system: string;
	readonly hex: Way;
	readonly uv: Way;
};

export type Facts = {
	readonly platform: string;
	readonly arch: string;
	/** `/etc/os-release`, on Linux. */
	readonly release: string;
	/** Which of the package managers asked about are there. */
	readonly has: (program: string) => boolean;
	/** Whether the processor is new enough for Hex's own builds (AVX2). */
	readonly avx2: boolean;
};

const HEX_SCRIPT = "curl -fsSL https://anoma.ly/hex/install-linux.sh | sh";
const UV_SCRIPT = "curl -LsSf https://astral.sh/uv/install.sh | sh";
const DOWNLOAD = "https://anoma.ly/hex/download";

export function waysOf({ platform, arch, release, has, avx2 }: Facts): Omit<Machine, "host"> {
	const field = (name: string) => new RegExp(`^${name}="?([^"\n]*)"?$`, "m").exec(release)?.[1] ?? "";
	if (platform === "darwin") {
		const uv = { command: has("brew") ? "brew install uv" : UV_SCRIPT };
		// Hex is made for Apple's own processors alone.
		const mac = has("brew")
			? { command: "brew install --cask anomalyco/tap/hex" }
			: { link: `${DOWNLOAD}/macos-arm64-dmg` };
		return { system: "macOS", hex: arch === "arm64" ? mac : {}, uv };
	}
	if (platform === "win32") {
		const uv = { command: "winget install --id=astral-sh.uv -e" };
		return {
			system: "Windows",
			hex: { link: `${DOWNLOAD}/windows-${arch === "arm64" ? "arm64" : "x64"}-setup` },
			uv,
		};
	}
	const system = field("PRETTY_NAME") || "Linux";
	const ids = [field("ID"), ...field("ID_LIKE").split(" ")];
	const builds = arch === "arm64" || (arch === "x64" && avx2);
	const way = (): Way => {
		if (!builds) return {};
		// Omarchy has it in its own packages; elsewhere on Arch it is in the AUR.
		if (ids[0] === "omarchy") return { command: "sudo pacman -S hex-bin" };
		const helper = ["yay", "paru"].find(has);
		if (ids.includes("arch") && helper !== undefined) return { command: `${helper} -S hex-bin` };
		if (ids[0] === "nixos") return { command: "nix profile add github:anomalyco/hex" };
		return { command: HEX_SCRIPT };
	};
	const uv =
		ids.includes("arch") || ids[0] === "omarchy"
			? "sudo pacman -S uv"
			: ids[0] === "nixos"
				? "nix profile add nixpkgs#uv"
				: UV_SCRIPT;
	return { system, hex: way(), uv: { command: uv } };
}

export async function machine(): Promise<Machine> {
	const [release, processor] = await Promise.all(
		["/etc/os-release", "/proc/cpuinfo"].map((file) => readFile(file, "utf8").catch(() => "")),
	);
	const there = new Set<string>();
	for (const program of ["brew", "yay", "paru"]) if ((await placesOf(program)).length > 0) there.add(program);
	const facts: Facts = {
		platform: process.platform,
		arch: process.arch,
		release: release ?? "",
		has: (program) => there.has(program),
		avx2: !processor || /\bavx2\b/.test(processor),
	};
	return { host: hostname(), ...waysOf(facts) };
}

/**
 * Where `program` is: on this server's path, then where installers put it for the person alone. A server started before
 * an install, or by the desktop, often has a path without those.
 */
export async function placesOf(program: string, env: NodeJS.ProcessEnv = process.env): Promise<readonly string[]> {
	const home = env.HOME ?? homedir();
	const folders = [
		...(env.PATH ?? "").split(delimiter),
		join(home, ".local/bin"),
		join(home, ".cargo/bin"),
		join(home, ".nix-profile/bin"),
		"/opt/homebrew/bin",
		"/usr/local/bin",
		"/Applications/Hex.app/Contents/MacOS",
		...(env.APPDATA === undefined ? [] : [join(env.APPDATA, "hex", "bin")]),
	];
	const names = process.platform === "win32" ? [`${program}.exe`, `${program}.com`] : [program];
	const found: string[] = [];
	for (const place of new Set(
		folders.filter((each) => each !== "").flatMap((each) => names.map((name) => join(each, name))),
	))
		if (
			await access(place, constants.X_OK).then(
				() => true,
				() => false,
			)
		)
			found.push(place);
	return found;
}
