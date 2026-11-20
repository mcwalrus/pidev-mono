/**
 * @pidev/brew-context — tells the agent which Homebrew tools the machine has.
 *
 * `brew bundle dump` writes a Brewfile describing every installed tool. Running
 * it once per session and injecting the parsed list means the agent stops
 * guessing whether `jq`, `rg`, or `gh` exist. The dump goes to stdout, so
 * nothing is written to disk.
 *
 * A failed dump is reported to the user at session start rather than swallowed.
 * If it failed, the first prompt retries once; `/brew` re-runs on demand.
 */

import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { registerBrewCommand } from "./command.js";
import { type BrewDumpOptions, type BrewDumpResult, dumpBrewfile } from "./dump.js";
import { formatToolsSection, parseBrewfile } from "./tools.js";

/** Prompt section tag carrying the inventory. */
export const SECTION_NAME = "brew_tools";

/** The seam the harness uses to run Homebrew; injected in tests. */
export interface BrewContextDeps {
	dump(options: BrewDumpOptions): Promise<BrewDumpResult>;
}

export default function register(pi: ExtensionAPI): void {
	registerWith(pi, {
		dump: (options) => dumpBrewfile((command, args, execOptions) => pi.exec(command, args, execOptions), options),
	});
}

export function registerWith(pi: ExtensionAPI, deps: BrewContextDeps): void {
	let injected = false;
	let sessionAttempt: Promise<BrewDumpResult> | undefined;

	pi.on("session_start", async (_event, ctx) => {
		injected = false;
		sessionAttempt = deps.dump({ signal: ctx.signal });
		const result = await sessionAttempt;
		if (!result.ok && ctx.hasUI) ctx.ui.notify(result.error, "error");
	});

	pi.on("before_agent_start", async (event, ctx) => {
		if (injected || event.messageType !== "user") return;
		// The session-start dump is already running; reuse it, and retry once if it failed.
		const first = await (sessionAttempt ?? deps.dump({ signal: ctx.signal }));
		const result = first.ok ? first : await deps.dump({ signal: ctx.signal });
		if (!result.ok) {
			injected = true;
			return;
		}
		const section = formatToolsSection(parseBrewfile(result.text));
		if (section === undefined) {
			injected = true;
			return;
		}
		const options = event.systemPromptOptions;
		if (options?.sections === undefined) return;
		options.sections[SECTION_NAME] = section;
		injected = true;
	});

	registerBrewCommand(pi, (ctx) => deps.dump({ signal: ctx.signal }));
}
