import { describe, expect, it } from "vitest";
import { formatToolsSection, parseBrewfile } from "./tools.js";

describe("parseBrewfile", () => {
	it("attaches the description comment directly above each directive", () => {
		const tools = parseBrewfile(
			[
				"# Static checker for GitHub Actions workflow files",
				'brew "actionlint"',
				"# Toolchain of the web",
				'brew "biome"',
				'cask "docker"',
			].join("\n"),
		);
		expect(tools).toEqual([
			{ kind: "brew", name: "actionlint", description: "Static checker for GitHub Actions workflow files" },
			{ kind: "brew", name: "biome", description: "Toolchain of the web" },
			{ kind: "cask", name: "docker" },
		]);
	});

	it("captures the name from every directive kind, ignoring trailing options", () => {
		const tools = parseBrewfile(
			[
				'brew "foo", args: ["--HEAD"], restart_service: true',
				'mas "Xcode", id: 497799835',
				'vscode "biomejs.biome"',
				'go "golang.org/x/tools/cmd/stringer"',
				'npm "typescript"',
			].join("\n"),
		);
		expect(tools.map((tool) => [tool.kind, tool.name])).toEqual([
			["brew", "foo"],
			["mas", "Xcode"],
			["vscode", "biomejs.biome"],
			["go", "golang.org/x/tools/cmd/stringer"],
			["npm", "typescript"],
		]);
	});

	it("skips taps, which name sources rather than tools", () => {
		const tools = parseBrewfile(['tap "homebrew/cask"', 'brew "jq"'].join("\n"));
		expect(tools).toEqual([{ kind: "brew", name: "jq" }]);
	});

	it("detaches a comment when a blank line separates it from the directive", () => {
		const tools = parseBrewfile(["# orphaned", "", 'brew "jq"'].join("\n"));
		expect(tools).toEqual([{ kind: "brew", name: "jq" }]);
	});

	it("ignores unrecognised lines and empty names", () => {
		const tools = parseBrewfile(["not a directive", 'brew ""', 'brew "jq"'].join("\n"));
		expect(tools).toEqual([{ kind: "brew", name: "jq" }]);
	});

	it("handles CRLF line endings and empty input", () => {
		expect(parseBrewfile('brew "jq"\r\ncask "docker"\r\n')).toEqual([
			{ kind: "brew", name: "jq" },
			{ kind: "cask", name: "docker" },
		]);
		expect(parseBrewfile("")).toEqual([]);
	});
});

describe("formatToolsSection", () => {
	it("returns undefined when the dump named no tools", () => {
		expect(formatToolsSection([])).toBeUndefined();
	});

	it("renders names, kinds, and descriptions under the cap", () => {
		const section = formatToolsSection([
			{ kind: "brew", name: "actionlint", description: "Static checker" },
			{ kind: "cask", name: "docker" },
		]);
		expect(section).toContain("<available_tools>");
		expect(section).toContain("<name>actionlint</name>");
		expect(section).toContain("<kind>brew</kind>");
		expect(section).toContain("<description>Static checker</description>");
		expect(section).toContain("<name>docker</name>");
	});

	it("escapes XML-hostile characters in names and descriptions", () => {
		const section = formatToolsSection([{ kind: "brew", name: "a&b", description: "<script> & 'x'" }]);
		expect(section).toContain("<name>a&amp;b</name>");
		expect(section).toContain("<description>&lt;script&gt; &amp; &apos;x&apos;</description>");
	});

	it("drops descriptions when the detailed form exceeds the cap", () => {
		const section = formatToolsSection([{ kind: "brew", name: "jq", description: "x".repeat(500) }], 300);
		expect(section).toContain("Descriptions omitted");
		expect(section).not.toContain("xxxxx");
	});

	it("truncates with a pointer to /brew when even the compact form is too large", () => {
		const tools = Array.from({ length: 20 }, (_, index) => ({ kind: "brew", name: `tool-${index}` }));
		const section = formatToolsSection(tools, 100);
		expect(section).toContain("Run /brew for the full list");
	});
});
