// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";

const BASE = "http://localhost:9100/codevault-assets";
const USER = "u-1";

const storage = { putObject: vi.fn(), deleteObject: vi.fn() };
vi.mock("./storage", () => storage);

const processAvatar = vi.fn();
vi.mock("./process-avatar", async (importOriginal) => ({
	...(await importOriginal<object>()),
	processAvatar,
}));

const currentSession = vi.fn();
vi.mock("@/lib/auth/session", () => ({ currentSession }));

const updateUser = vi.fn();
vi.mock("@/lib/auth/auth", () => ({
	getAuth: () => ({ api: { updateUser } }),
}));

vi.mock("next/headers", () => ({ headers: async () => new Headers() }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn(), refresh: vi.fn() }));

const { uploadAvatar } = await import("./avatar");
const { AvatarError } = await import("./process-avatar");

const KEY = new RegExp(`^avatars/${USER}/[0-9a-f]{32}\\.webp$`);

function signedIn(email = "user@example.com", image: string | null = null) {
	currentSession.mockResolvedValue({
		user: { id: USER, email, name: "User", image },
		session: { id: "s-1" },
	});
}

function form(value: File | string = new File(["img"], "me.png")) {
	const data = new FormData();
	data.set("avatar", value);
	return data;
}

const putKey = () => storage.putObject.mock.calls[0][0] as string;

describe("uploadAvatar", () => {
	beforeEach(() => {
		vi.clearAllMocks();
		vi.spyOn(console, "error").mockImplementation(() => {});
		storage.putObject.mockResolvedValue(undefined);
		storage.deleteObject.mockResolvedValue(undefined);
		processAvatar.mockResolvedValue(Buffer.from("webp"));
		updateUser.mockResolvedValue({ status: true });
	});

	it("refuses a signed-out visitor", async () => {
		currentSession.mockResolvedValue(null);
		expect(await uploadAvatar(form())).toEqual({ ok: false, error: "auth" });
		expect(storage.putObject).not.toHaveBeenCalled();
	});

	it("refuses the shared demo account without touching the bucket", async () => {
		signedIn("test@codevault");
		expect(await uploadAvatar(form())).toEqual({ ok: false, error: "demo" });
		expect(storage.putObject).toHaveBeenCalledTimes(0);
	});

	it.each([
		["an injection string", "x' OR 1=1--"],
		["an empty field", ""],
	])("refuses %s instead of a file", async (_, value) => {
		signedIn();
		expect(await uploadAvatar(form(value))).toEqual({
			ok: false,
			error: "type",
		});
		expect(processAvatar).not.toHaveBeenCalled();
	});

	it("refuses a missing field", async () => {
		signedIn();
		expect(await uploadAvatar(new FormData())).toEqual({
			ok: false,
			error: "type",
		});
	});

	it.each([
		["type", "type"],
		["decode", "type"],
		["size", "size"],
	] as const)("maps a %s refusal to %s", async (reason, error) => {
		signedIn();
		processAvatar.mockRejectedValue(new AvatarError(reason));
		expect(await uploadAvatar(form())).toEqual({ ok: false, error });
		expect(storage.putObject).not.toHaveBeenCalled();
	});

	it("refuses an oversized file before reading it", async () => {
		signedIn();
		const big = new File([new Uint8Array(4 * 1024 * 1024 + 1)], "big.png");
		expect(await uploadAvatar(form(big))).toEqual({ ok: false, error: "size" });
		expect(processAvatar).not.toHaveBeenCalled();
	});

	it("stores a random key, sets the image and deletes the old avatar", async () => {
		const old = `${BASE}/avatars/${USER}/${"a".repeat(32)}.webp`;
		signedIn("user@example.com", old);
		const res = await uploadAvatar(form());

		expect(storage.putObject).toHaveBeenCalledWith(
			expect.stringMatching(KEY),
			Buffer.from("webp"),
			"image/webp",
		);
		const url = `${BASE}/${putKey()}`;
		expect(res).toEqual({ ok: true, url });
		expect(updateUser).toHaveBeenCalledWith(
			expect.objectContaining({ body: { image: url } }),
		);
		expect(storage.deleteObject).toHaveBeenCalledExactlyOnceWith(
			`avatars/${USER}/${"a".repeat(32)}.webp`,
		);
	});

	it("gives each upload a new key", async () => {
		signedIn();
		await uploadAvatar(form());
		await uploadAvatar(form());
		const [a, b] = storage.putObject.mock.calls.map((c) => c[0]);
		expect(a).not.toBe(b);
	});

	it.each([
		["another host", `https://elsewhere.example/avatars/${USER}/x.webp`],
		["another user's folder", `${BASE}/avatars/u-2/x.webp`],
		["a user id prefix", `${BASE}/avatars/${USER}0/${"a".repeat(32)}.webp`],
		["a path escape", `${BASE}/avatars/${USER}/../u-2/${"a".repeat(32)}.webp`],
		["a name this action never makes", `${BASE}/avatars/${USER}/x.webp`],
	])("keeps an old image on %s", async (_, old) => {
		signedIn("user@example.com", old);
		expect((await uploadAvatar(form())).ok).toBe(true);
		expect(storage.deleteObject).not.toHaveBeenCalled();
	});

	it("a failed delete of the old avatar still succeeds", async () => {
		signedIn(
			"user@example.com",
			`${BASE}/avatars/${USER}/${"b".repeat(32)}.webp`,
		);
		storage.deleteObject.mockRejectedValue(new Error("boom"));
		expect((await uploadAvatar(form())).ok).toBe(true);
	});

	it("removes the new object and keeps the old one when updateUser fails", async () => {
		const old = `${BASE}/avatars/${USER}/old.webp`;
		signedIn("user@example.com", old);
		updateUser.mockRejectedValue(new Error("forbidden"));
		expect(await uploadAvatar(form())).toEqual({ ok: false, error: "failed" });
		expect(storage.deleteObject).toHaveBeenCalledExactlyOnceWith(putKey());
	});

	it("fails without calling updateUser when the upload fails", async () => {
		signedIn();
		storage.putObject.mockRejectedValue(new Error("s3 down"));
		expect(await uploadAvatar(form())).toEqual({ ok: false, error: "failed" });
		expect(updateUser).not.toHaveBeenCalled();
	});
});
