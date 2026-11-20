/**
 * Runs `brew bundle dump` and returns the Brewfile it writes.
 *
 * The dump is piped to stdout (`--file=-`) so no file is written to disk, and
 * taps are excluded as they are package sources rather than tools. A failure is
 * returned, never thrown: the caller reports it to the user and keeps the
 * session alive.
 */

import type { ExecOptions, ExecResult } from "@earendil-works/pi-coding-agent";

/** The options the extension passes to a dump. */
export interface BrewDumpOptions {
	/** Cancels a dump when the session is torn down. */
	signal?: AbortSignal;
	/** Kills the dump after this many milliseconds. */
	timeoutMs?: number;
}

/** A dump either yields the Brewfile text or an error worth reporting. */
export type BrewDumpResult = { ok: true; text: string } | { ok: false; error: string };

/** Host-provided command runner, matching `pi.exec`. */
export type Exec = (command: string, args: string[], options?: ExecOptions) => Promise<ExecResult>;

/** `--file=-` pipes the Brewfile to stdout; `--no-tap` drops non-tool entries. */
export const BREW_DUMP_ARGS = ["bundle", "dump", "--file=-", "--force", "--no-tap"];
export const DEFAULT_DUMP_TIMEOUT_MS = 30_000;

const FAILURE_DETAIL_LINES = 3;

function lastLines(text: string): string {
	const lines = text.trim().split("\n");
	return lines.slice(-FAILURE_DETAIL_LINES).join(" ");
}

/** A one-line explanation of a failed dump, preferring brew's own stderr. */
export function describeDumpFailure(result: ExecResult): string {
	if (result.killed) return "`brew bundle dump` did not finish (timed out or exceeded the output limit).";
	const detail = lastLines(result.stderr || result.stdout);
	if (detail !== "") return `\`brew bundle dump\` failed: ${detail}`;
	return `\`brew bundle dump\` exited with code ${result.code}.`;
}

export async function dumpBrewfile(exec: Exec, options: BrewDumpOptions = {}): Promise<BrewDumpResult> {
	let result: ExecResult;
	try {
		result = await exec("brew", BREW_DUMP_ARGS, {
			signal: options.signal,
			timeout: options.timeoutMs ?? DEFAULT_DUMP_TIMEOUT_MS,
		});
	} catch (error) {
		const message = error instanceof Error ? error.message : String(error);
		return { ok: false, error: `Could not run \`brew bundle dump\`: ${message}` };
	}
	if (result.code !== 0 || result.killed) return { ok: false, error: describeDumpFailure(result) };
	if (result.stdout.trim() === "") return { ok: false, error: "`brew bundle dump` produced no output." };
	return { ok: true, text: result.stdout };
}
