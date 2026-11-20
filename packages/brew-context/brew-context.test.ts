import { createMockCtx, createMockPi, type MockPi } from "@pidev/test-utils";
import { describe, expect, it, vi } from "vitest";
import { COMMAND_NAME } from "./command.js";
import { BREW_DUMP_ARGS } from "./dump.js";
import register, { type BrewContextDeps, registerWith, SECTION_NAME } from "./index.js";

const BREWFILE = [
	"# Static checker for GitHub Actions workflow files",
	'brew "actionlint"',
	"# Toolchain of the web",
	'brew "biome"',
	'cask "docker"',
].join("\n");

const DUMP_FAILURE = "`brew bundle dump` failed: brew: command not found";

interface PromptOptions {
	sections: Record<string, string>;
}

function promptOptions(): PromptOptions {
	return { sections: {} };
}

function notifyOf(ctx: Ctx): ReturnType<typeof vi.fn> {
	return ctx.ui.notify as unknown as ReturnType<typeof vi.fn>;
}

function okDeps(text = BREWFILE): BrewContextDeps {
	return { dump: vi.fn(async () => ({ ok: true as const, text })) };
}

function failingDeps(error = DUMP_FAILURE): BrewContextDeps {
	return { dump: vi.fn(async () => ({ ok: false as const, error })) };
}

function build(deps: BrewContextDeps): MockPi {
	const mock = createMockPi();
	registerWith(mock.pi, deps);
	return mock;
}

type Ctx = ReturnType<typeof createMockCtx>;

async function emitSessionStart(mock: MockPi, ctx: Ctx): Promise<void> {
	await mock.captured.events.get("session_start")![0]({ type: "session_start", reason: "startup" }, ctx);
}

async function emitPrompt(
	mock: MockPi,
	ctx: Ctx,
	options: PromptOptions,
	messageType: "user" | "custom" = "user",
): Promise<void> {
	await mock.captured.events.get("before_agent_start")![0](
		{ type: "before_agent_start", messageType, prompt: "hi", systemPrompt: "", systemPromptOptions: options },
		ctx,
	);
}

describe("registration", () => {
	it("registers the session lifecycle and the /brew command, and no model-callable tool", () => {
		const mock = build(okDeps());
		expect(mock.captured.tools.size).toBe(0);
		expect(mock.captured.events.get("session_start")).toHaveLength(1);
		expect(mock.captured.events.get("before_agent_start")).toHaveLength(1);
		expect(mock.captured.commands.has(COMMAND_NAME)).toBe(true);
	});
});

describe("a successful dump", () => {
	it("injects the inventory into the first user prompt", async () => {
		const mock = build(okDeps());
		const ctx = createMockCtx({ hasUI: true });
		const options = promptOptions();
		await emitSessionStart(mock, ctx);
		await emitPrompt(mock, ctx, options);
		expect(options.sections[SECTION_NAME]).toContain("<name>actionlint</name>");
		expect(options.sections[SECTION_NAME]).toContain("<name>docker</name>");
	});

	it("leaves a run started by a custom message alone until the first user prompt", async () => {
		const mock = build(okDeps());
		const ctx = createMockCtx({ hasUI: true });
		const options = promptOptions();
		await emitSessionStart(mock, ctx);
		await emitPrompt(mock, ctx, options, "custom");
		expect(options.sections[SECTION_NAME]).toBeUndefined();
		await emitPrompt(mock, ctx, options);
		expect(options.sections[SECTION_NAME]).toContain("actionlint");
	});

	it("does not recompute the section on later prompts", async () => {
		const deps = okDeps();
		const mock = build(deps);
		const ctx = createMockCtx({ hasUI: true });
		await emitSessionStart(mock, ctx);
		await emitPrompt(mock, ctx, promptOptions());
		await emitPrompt(mock, ctx, promptOptions());
		expect(deps.dump).toHaveBeenCalledTimes(1);
	});

	it("injects nothing when the dump named no tools", async () => {
		const mock = build(okDeps(""));
		const ctx = createMockCtx({ hasUI: true });
		const options = promptOptions();
		await emitSessionStart(mock, ctx);
		await emitPrompt(mock, ctx, options);
		expect(options.sections[SECTION_NAME]).toBeUndefined();
	});
});

describe("a failed dump", () => {
	it("reports the failure to the user at session start", async () => {
		const mock = build(failingDeps());
		const ctx = createMockCtx({ hasUI: true });
		await emitSessionStart(mock, ctx);
		expect(notifyOf(ctx)).toHaveBeenCalledWith(DUMP_FAILURE, "error");
	});

	it("stays silent without a UI", async () => {
		const mock = build(failingDeps());
		const ctx = createMockCtx({ hasUI: false });
		await emitSessionStart(mock, ctx);
		expect(notifyOf(ctx)).not.toHaveBeenCalled();
	});

	it("retries once on the first prompt and injects the list when the retry succeeds", async () => {
		const dump = vi
			.fn<BrewContextDeps["dump"]>()
			.mockResolvedValueOnce({ ok: false, error: DUMP_FAILURE })
			.mockResolvedValueOnce({ ok: true, text: BREWFILE });
		const mock = build({ dump });
		const ctx = createMockCtx({ hasUI: true });
		const options = promptOptions();
		await emitSessionStart(mock, ctx);
		await emitPrompt(mock, ctx, options);
		expect(dump).toHaveBeenCalledTimes(2);
		expect(options.sections[SECTION_NAME]).toContain("actionlint");
	});

	it("injects nothing when the retry also fails", async () => {
		const mock = build(failingDeps());
		const ctx = createMockCtx({ hasUI: true });
		const options = promptOptions();
		await emitSessionStart(mock, ctx);
		await emitPrompt(mock, ctx, options);
		expect(options.sections[SECTION_NAME]).toBeUndefined();
	});
});

describe("the /brew command", () => {
	async function runCommand(mock: MockPi, ctx: Ctx): Promise<void> {
		await mock.captured.commands.get(COMMAND_NAME)!.handler("", ctx as never);
	}

	it("re-runs the dump and groups the tools by kind", async () => {
		const deps = okDeps();
		const mock = build(deps);
		const ctx = createMockCtx({ hasUI: true });
		await runCommand(mock, ctx);
		const text = notifyOf(ctx).mock.calls.at(-1)?.[0] as string;
		expect(text).toContain("brew (2)");
		expect(text).toContain("cask (1)");
		expect(text).toContain("  actionlint - Static checker for GitHub Actions workflow files");
		expect(deps.dump).toHaveBeenCalledTimes(1);
	});

	it("reports a failed re-run as an error", async () => {
		const mock = build(failingDeps());
		const ctx = createMockCtx({ hasUI: true });
		await runCommand(mock, ctx);
		expect(notifyOf(ctx)).toHaveBeenCalledWith(DUMP_FAILURE, "error");
	});

	it("does nothing without a UI", async () => {
		const deps = okDeps();
		const mock = build(deps);
		const ctx = createMockCtx({ hasUI: false });
		await runCommand(mock, ctx);
		expect(notifyOf(ctx)).not.toHaveBeenCalled();
		expect(deps.dump).not.toHaveBeenCalled();
	});
});

describe("default wiring", () => {
	it("runs brew through pi.exec", async () => {
		const exec = vi.fn(async () => ({ stdout: BREWFILE, stderr: "", code: 0, killed: false }));
		const { pi, captured } = createMockPi({ exec } as never);
		register(pi);
		const ctx = createMockCtx({ hasUI: true });
		await captured.events.get("session_start")![0]({ type: "session_start", reason: "startup" }, ctx);
		expect(exec).toHaveBeenCalledWith(
			"brew",
			BREW_DUMP_ARGS,
			expect.objectContaining({ timeout: expect.any(Number) }),
		);
	});
});
