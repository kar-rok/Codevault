// @vitest-environment node
import { Code, ConnectError } from "@connectrpc/connect";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { randomNumberClient } from "@/lib/grpc/client";
import { getRandomNumber } from "./random-number";

vi.mock("@/lib/grpc/client", () => ({ randomNumberClient: vi.fn() }));

const UNAVAILABLE = "Couldn't reach the number service. Try again.";
const getRandomNumberRpc = vi.fn();

describe("getRandomNumber", () => {
	beforeEach(() => {
		getRandomNumberRpc.mockReset();
		vi.mocked(randomNumberClient).mockReturnValue({
			getRandomNumber: getRandomNumberRpc,
		} as unknown as ReturnType<typeof randomNumberClient>);
	});

	it("returns value on success", async () => {
		getRandomNumberRpc.mockResolvedValue({ value: 42 });
		await expect(getRandomNumber()).resolves.toEqual({ ok: true, value: 42 });
		expect(getRandomNumberRpc).toHaveBeenCalledWith(
			{ min: 1, max: 100 },
			{ timeoutMs: 3000 },
		);
	});

	it("maps ConnectError to error result", async () => {
		getRandomNumberRpc.mockRejectedValue(
			new ConnectError("down", Code.Unavailable),
		);
		await expect(getRandomNumber()).resolves.toEqual({
			ok: false,
			error: UNAVAILABLE,
		});
	});

	it("maps unknown error to generic error", async () => {
		getRandomNumberRpc.mockRejectedValue(new Error("secret internals"));
		const result = await getRandomNumber();
		expect(result).toEqual({ ok: false, error: UNAVAILABLE });
	});
});
