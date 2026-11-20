/**
 * The `/brew` command: re-runs the dump on demand and shows the tool inventory
 * to the user. It exists for the cases the prompt section cannot cover — a
 * failed session-start dump, or a tool installed mid-session.
 */

import type { ExtensionAPI, ExtensionCommandContext } from "@earendil-works/pi-coding-agent";
import type { BrewDumpResult } from "./dump.js";
import { type BrewTool, parseBrewfile } from "./tools.js";

export const COMMAND_NAME = "brew";
export const DEFAULT_AUDIT_BYTE_CAP = 8192;

function bounded(text: string, byteCap: number): string {
	if (Buffer.byteLength(text, "utf8") <= byteCap) return text;
	const notice = "(output truncated)";
	const out: string[] = [];
	let bytes = 0;
	const noticeBytes = Buffer.byteLength(notice, "utf8") + 1;
	for (const line of text.split("\n")) {
		const size = Buffer.byteLength(line, "utf8") + 1;
		if (bytes + size + noticeBytes > byteCap) break;
		out.push(line);
		bytes += size;
	}
	out.push(notice);
	return out.join("\n");
}

/** Group tools by directive, preserving dump order, with descriptions when present. */
export function formatToolAudit(tools: readonly BrewTool[], byteCap = DEFAULT_AUDIT_BYTE_CAP): string {
	if (tools.length === 0) return "No tools were found in the Homebrew dump.";
	const groups = new Map<string, BrewTool[]>();
	for (const tool of tools) {
		const group = groups.get(tool.kind);
		if (group) group.push(tool);
		else groups.set(tool.kind, [tool]);
	}
	const lines: string[] = [];
	for (const [kind, group] of groups) {
		lines.push(`${kind} (${group.length})`);
		for (const tool of group) {
			lines.push(tool.description ? `  ${tool.name} - ${tool.description}` : `  ${tool.name}`);
		}
	}
	return bounded(lines.join("\n"), byteCap);
}

export function registerBrewCommand(
	pi: ExtensionAPI,
	run: (ctx: ExtensionCommandContext) => Promise<BrewDumpResult>,
): void {
	pi.registerCommand(COMMAND_NAME, {
		description: "List the command-line tools Homebrew has installed on this machine",
		handler: async (_args, ctx) => {
			if (!ctx.hasUI) return;
			const result = await run(ctx);
			if (!result.ok) {
				ctx.ui.notify(result.error, "error");
				return;
			}
			ctx.ui.notify(formatToolAudit(parseBrewfile(result.text)), "info");
		},
	});
}
