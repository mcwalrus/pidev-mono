/**
 * Parses a Brewfile and formats the tool inventory for the system prompt.
 *
 * `brew bundle dump` describes each entry directly above its line, so a
 * description comment attaches to the next directive. Parsing is line-based and
 * tolerant: an unrecognised line is skipped rather than aborting the dump.
 */

export interface BrewTool {
	/** Brewfile directive: `brew`, `cask`, `mas`, `vscode`, `go`, `npm`, ... */
	kind: string;
	/** The quoted package name on the directive line. */
	name: string;
	/** The comment line directly above the directive, when present. */
	description?: string;
}

/** Directives that name package sources rather than tools. */
const EXCLUDED_KINDS = new Set(["tap"]);

const DIRECTIVE = /^([a-z][a-z0-9_-]*)\s+"([^"]*)"/;
const COMMENT = /^#\s?(.*)$/;

export const DEFAULT_SECTION_BYTE_CAP = 12288;

const USAGE = [
	"The following tools are installed on this machine (snapshot of `brew bundle dump`).",
	"Treat this list as the inventory of available command-line tools.",
];

export function parseBrewfile(text: string): BrewTool[] {
	const tools: BrewTool[] = [];
	let description: string | undefined;
	for (const raw of text.split("\n")) {
		const line = raw.trim();
		if (line === "") {
			description = undefined;
			continue;
		}
		const comment = COMMENT.exec(line);
		if (comment) {
			const body = comment[1].trim();
			description = body === "" ? undefined : body;
			continue;
		}
		const directive = DIRECTIVE.exec(line);
		if (directive === null) {
			description = undefined;
			continue;
		}
		const kind = directive[1];
		const name = directive[2];
		if (name !== "" && !EXCLUDED_KINDS.has(kind)) {
			tools.push(description === undefined ? { kind, name } : { kind, name, description });
		}
		description = undefined;
	}
	return tools;
}

function escapeXml(value: string): string {
	return value
		.replace(/&/g, "&amp;")
		.replace(/</g, "&lt;")
		.replace(/>/g, "&gt;")
		.replace(/"/g, "&quot;")
		.replace(/'/g, "&apos;");
}

function renderDetailed(tools: readonly BrewTool[]): string {
	const lines = ["", "", ...USAGE, "", "<available_tools>"];
	for (const tool of tools) {
		lines.push("  <tool>");
		lines.push(`    <name>${escapeXml(tool.name)}</name>`);
		lines.push(`    <kind>${escapeXml(tool.kind)}</kind>`);
		if (tool.description) lines.push(`    <description>${escapeXml(tool.description)}</description>`);
		lines.push("  </tool>");
	}
	lines.push("</available_tools>");
	return lines.join("\n");
}

function renderCompact(tools: readonly BrewTool[]): string {
	const lines = ["", "", USAGE[0], "Descriptions omitted to fit the prompt budget.", "", "<available_tools>"];
	for (const tool of tools) {
		lines.push(`  <tool kind="${escapeXml(tool.kind)}">${escapeXml(tool.name)}</tool>`);
	}
	lines.push("</available_tools>");
	return lines.join("\n");
}

function renderTruncated(tools: readonly BrewTool[], byteCap: number): string {
	const notice = "Truncated to fit the prompt budget. Run /brew for the full list.";
	const lines = ["", "", USAGE[0], "", "<available_tools>"];
	let bytes = Buffer.byteLength(lines.join("\n"), "utf8") + Buffer.byteLength(notice, "utf8") + 1;
	for (const tool of tools) {
		const entry = `  <tool kind="${escapeXml(tool.kind)}">${escapeXml(tool.name)}</tool>`;
		const size = Buffer.byteLength(entry, "utf8") + 1;
		if (bytes + size > byteCap) break;
		lines.push(entry);
		bytes += size;
	}
	lines.push("</available_tools>");
	lines.push(notice);
	return lines.join("\n");
}

/**
 * Format the `brew_tools` prompt section, or undefined when the dump named no
 * tools. Descriptions are kept while they fit the cap, then dropped, then the
 * list is truncated rather than silently emptying the section.
 */
export function formatToolsSection(
	tools: readonly BrewTool[],
	byteCap: number = DEFAULT_SECTION_BYTE_CAP,
): string | undefined {
	if (tools.length === 0) return undefined;
	const detailed = renderDetailed(tools);
	if (Buffer.byteLength(detailed, "utf8") <= byteCap) return detailed;
	const compact = renderCompact(tools);
	if (Buffer.byteLength(compact, "utf8") <= byteCap) return compact;
	return renderTruncated(tools, byteCap);
}
