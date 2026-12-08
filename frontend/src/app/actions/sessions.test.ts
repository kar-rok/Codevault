// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";

const revokeDevice = vi.fn();
vi.mock("@/lib/auth/devices", () => ({ revokeDevice }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn(), refresh: vi.fn() }));

const { revokeDeviceAction } = await import("./sessions");
const run = (id?: unknown) => {
	const form = new FormData();
	if (id !== undefined) form.set("id", id as string);
	return revokeDeviceAction(form);
};

describe("revokeDeviceAction", () => {
	beforeEach(() => {
		vi.clearAllMocks();
		revokeDevice.mockResolvedValue(true);
	});

	it("passes a well-formed id through", async () => {
		await run("abc_DEF-123");
		expect(revokeDevice).toHaveBeenCalledWith("abc_DEF-123");
	});

	it.each([
		["missing", undefined],
		["empty", ""],
		["too long", "a".repeat(65)],
		["slash", "a/b"],
		["space", "a b"],
		["newline", "abc\n"],
		["file", new Blob(["x"])],
	])("rejects %s ids before any RPC", async (_n, id) => {
		await run(id);
		expect(revokeDevice).not.toHaveBeenCalled();
	});
});
