import { describe, expect, it, vi } from "vitest";
import { BREW_DUMP_ARGS, DEFAULT_DUMP_TIMEOUT_MS, dumpBrewfile, type Exec } from "./dump.js";

function result(overrides: Partial<Awaited<ReturnType<Exec>>> = {}): Awaited<ReturnType<Exec>> {
	return { stdout: "", stderr: "", code: 0, killed: false, ...overrides };
}

describe("dumpBrewfile", () => {
	it("returns the Brewfile text and runs brew with the expected arguments", async () => {
		const exec = vi.fn<Exec>(async () => result({ stdout: 'brew "jq"\n' }));
		const dump = await dumpBrewfile(exec);
		expect(dump).toEqual({ ok: true, text: 'brew "jq"\n' });
		expect(exec).toHaveBeenCalledWith("brew", BREW_DUMP_ARGS, {
			signal: undefined,
			timeout: DEFAULT_DUMP_TIMEOUT_MS,
		});
	});

	it("passes the caller's signal and timeout through", async () => {
		const exec = vi.fn<Exec>(async () => result({ stdout: 'brew "jq"\n' }));
		const controller = new AbortController();
		await dumpBrewfile(exec, { signal: controller.signal, timeoutMs: 1234 });
		expect(exec).toHaveBeenCalledWith("brew", BREW_DUMP_ARGS, { signal: controller.signal, timeout: 1234 });
	});

	it("reports brew's stderr on a non-zero exit", async () => {
		const exec = vi.fn<Exec>(async () => result({ code: 1, stderr: "Error: brew not found\nsecond line\n" }));
		const dump = await dumpBrewfile(exec);
		expect(dump.ok).toBe(false);
		if (dump.ok) return;
		expect(dump.error).toContain("brew not found");
		expect(dump.error).toContain("failed");
	});

	it("falls back to the exit code when nothing was written", async () => {
		const exec = vi.fn<Exec>(async () => result({ code: 127 }));
		const dump = await dumpBrewfile(exec);
		expect(dump.ok).toBe(false);
		if (dump.ok) return;
		expect(dump.error).toContain("exited with code 127");
	});

	it("reports a killed command as unfinished", async () => {
		const exec = vi.fn<Exec>(async () => result({ code: 143, killed: true }));
		const dump = await dumpBrewfile(exec);
		expect(dump.ok).toBe(false);
		if (dump.ok) return;
		expect(dump.error).toContain("did not finish");
	});

	it("reports an empty dump rather than returning an empty inventory", async () => {
		const exec = vi.fn<Exec>(async () => result({ stdout: "   \n" }));
		const dump = await dumpBrewfile(exec);
		expect(dump.ok).toBe(false);
		if (dump.ok) return;
		expect(dump.error).toContain("produced no output");
	});

	it("reports a runner that throws instead of propagating", async () => {
		const exec = vi.fn<Exec>(async () => {
			throw new Error("spawn ENOENT");
		});
		const dump = await dumpBrewfile(exec);
		expect(dump.ok).toBe(false);
		if (dump.ok) return;
		expect(dump.error).toContain("spawn ENOENT");
	});
});
