import { type Client, Code, ConnectError } from "@connectrpc/connect";
import { betterAuth } from "better-auth";
import { magicLink } from "better-auth/plugins/magic-link";
import { beforeEach, describe, expect, it } from "vitest";
import type { AuthStoreService } from "@/gen/codevault/auth/v1/auth_store_service_pb";
import { grpcAdapter } from "./adapter";
import { fakeStore, hash, type Rec } from "./fake-store";

function adapterFor(client: Client<typeof AuthStoreService>) {
	return grpcAdapter(client)({});
}

const hour = () => new Date(Date.now() + 3_600_000);

describe("grpcAdapter", () => {
	let fake: ReturnType<typeof fakeStore>;
	let db: ReturnType<typeof adapterFor>;

	beforeEach(async () => {
		fake = fakeStore();
		db = adapterFor(fake.client);
		await db.create({
			model: "user",
			data: { id: "u1", name: "", email: "a@x.com", emailVerified: true },
			forceAllowId: true,
		});
	});

	it("finds users by id and email, and maps NotFound to null", async () => {
		expect(
			await db.findOne({
				model: "user",
				where: [{ field: "id", value: "u1" }],
			}),
		).toMatchObject({ email: "a@x.com", image: null });
		await db.findOne({
			model: "user",
			where: [{ field: "email", value: "a@x.com" }],
		});
		expect(fake.store.getUser).toHaveBeenLastCalledWith({
			key: { case: "email", value: "a@x.com" },
		});
		expect(
			await db.findOne({
				model: "user",
				where: [{ field: "id", value: "nope" }],
			}),
		).toBeNull();
	});

	it("updates a user by id with only the set fields", async () => {
		await db.update({
			model: "user",
			where: [{ field: "id", value: "u1" }],
			update: { name: "Ann" },
		});
		expect(fake.store.updateUser).toHaveBeenCalledWith(
			expect.objectContaining({ id: "u1", name: "Ann", email: undefined }),
		);
	});

	it("round-trips dates through Timestamp", async () => {
		const expiresAt = new Date("2031-05-06T07:08:09.123Z");
		await db.create({
			model: "session",
			data: { id: "s1", userId: "u1", token: "raw", expiresAt },
		});
		const found = await db.findOne<Rec>({
			model: "session",
			where: [{ field: "token", value: "raw" }],
		});
		expect(found?.expiresAt).toEqual(expiresAt);
		expect(found?.createdAt).toBeInstanceOf(Date);
	});

	it("returns the raw token for sessions looked up by token", async () => {
		const created = await db.create<Rec>({
			model: "session",
			data: { id: "s1", userId: "u1", token: "raw", expiresAt: hour() },
		});
		expect(created.token).toBe("raw");
		const [found] = await db.findMany<Rec>({
			model: "session",
			where: [{ field: "token", value: "raw" }],
			limit: 1,
		});
		expect(found.token).toBe("raw");
		const listed = await db.findMany<Rec>({
			model: "session",
			where: [{ field: "userId", value: "u1" }],
		});
		expect(listed[0].token).toBe(hash("raw"));
	});

	it("maps session update, delete and deleteMany", async () => {
		await db.create({
			model: "session",
			data: { id: "s1", userId: "u1", token: "raw", expiresAt: hour() },
		});
		const updated = await db.update<Rec>({
			model: "session",
			where: [{ field: "token", value: "raw" }],
			update: { userAgent: "ua" },
		});
		expect(updated?.userAgent).toBe("ua");
		expect(
			await db.update({
				model: "session",
				where: [{ field: "token", value: "gone" }],
				update: { userAgent: "ua" },
			}),
		).toBeNull();
		await db.delete({
			model: "session",
			where: [{ field: "id", value: "s1" }],
		});
		expect(fake.store.deleteSession).toHaveBeenLastCalledWith({
			key: { case: "id", value: "s1" },
		});
		await db.delete({
			model: "session",
			where: [{ field: "token", value: "raw" }],
		});
		expect(fake.store.deleteSession).toHaveBeenLastCalledWith({
			key: { case: "token", value: "raw" },
		});
		await db.deleteMany({
			model: "session",
			where: [{ field: "token", value: ["a", "b"], operator: "in" }],
		});
		expect(fake.store.deleteSession).toHaveBeenCalledWith({
			key: { case: "token", value: "b" },
		});
		await db.deleteMany({
			model: "session",
			where: [{ field: "userId", value: "u1" }],
		});
		expect(fake.store.deleteUserSessions).toHaveBeenCalledWith({
			userId: "u1",
		});
	});

	it("maps verification calls", async () => {
		await db.create({
			model: "verification",
			data: { id: "v1", identifier: "i", value: "x", expiresAt: hour() },
		});
		const [found] = await db.findMany<Rec>({
			model: "verification",
			where: [{ field: "identifier", value: "i" }],
			sortBy: { field: "createdAt", direction: "desc" },
			limit: 1,
		});
		expect(found.value).toBe("x");
		expect(
			await db.findOne({
				model: "verification",
				where: [{ field: "identifier", value: "none" }],
			}),
		).toBeNull();
		await db.delete({
			model: "verification",
			where: [{ field: "id", value: "v1" }],
		});
		expect(fake.store.deleteVerification).toHaveBeenLastCalledWith({
			key: { case: "id", value: "v1" },
		});
		await db.deleteMany({
			model: "verification",
			where: [{ field: "identifier", value: "i" }],
		});
		expect(fake.store.deleteVerification).toHaveBeenLastCalledWith({
			key: { case: "identifier", value: "i" },
		});
	});

	it("consumes a verification once", async () => {
		await db.create({
			model: "verification",
			data: { id: "v1", identifier: "i", value: "x", expiresAt: hour() },
			forceAllowId: true,
		});
		await db.findMany({
			model: "verification",
			where: [{ field: "identifier", value: "i" }],
			limit: 1,
		});
		expect(
			await db.consumeOne<Rec>({
				model: "verification",
				where: [{ field: "id", value: "v1" }],
			}),
		).toMatchObject({ value: "x" });
		expect(fake.verifications.size).toBe(0);
		expect(
			await db.consumeOne({
				model: "verification",
				where: [{ field: "id", value: "v1" }],
			}),
		).toBeNull();
	});

	it("refuses the consume when another caller deleted the row first", async () => {
		await db.create({
			model: "verification",
			data: { id: "v1", identifier: "i", value: "x", expiresAt: hour() },
			forceAllowId: true,
		});
		await db.findMany({
			model: "verification",
			where: [{ field: "identifier", value: "i" }],
			limit: 1,
		});
		fake.store.deleteVerification.mockResolvedValueOnce({ deleted: BigInt(0) });
		expect(
			await db.consumeOne({
				model: "verification",
				where: [{ field: "id", value: "v1" }],
			}),
		).toBeNull();
		expect(fake.store.deleteVerification).toHaveBeenCalledTimes(1);
	});

	it("still returns the consumed row when clearing its identifier fails", async () => {
		await db.create({
			model: "verification",
			data: { id: "v1", identifier: "i", value: "x", expiresAt: hour() },
			forceAllowId: true,
		});
		await db.findMany({
			model: "verification",
			where: [{ field: "identifier", value: "i" }],
			limit: 1,
		});
		fake.store.deleteVerification
			.mockResolvedValueOnce({ deleted: BigInt(1) })
			.mockRejectedValueOnce(new ConnectError("down", Code.Unavailable));
		expect(
			await db.consumeOne<Rec>({
				model: "verification",
				where: [{ field: "id", value: "v1" }],
			}),
		).toMatchObject({ value: "x" });
	});

	it("reports real delete counts", async () => {
		for (const [id, token] of [
			["s1", "t1"],
			["s2", "t2"],
		]) {
			await db.create({
				model: "session",
				data: { id, userId: "u1", token, expiresAt: hour() },
				forceAllowId: true,
			});
		}
		expect(
			await db.deleteMany({
				model: "session",
				where: [{ field: "token", value: ["t1", "nope"], operator: "in" }],
			}),
		).toBe(1);
		expect(
			await db.deleteMany({
				model: "session",
				where: [{ field: "userId", value: "u1" }],
			}),
		).toBe(1);
	});

	it("maps account calls", async () => {
		await db.create({
			model: "account",
			data: {
				id: "a1",
				userId: "u1",
				accountId: "u1",
				providerId: "magic-link",
			},
		});
		const [account] = await db.findMany<Rec>({
			model: "account",
			where: [{ field: "userId", value: "u1" }],
		});
		expect(account).toMatchObject({
			providerId: "magic-link",
			password: null,
			accessTokenExpiresAt: null,
		});
	});

	it("throws on unsupported shapes", async () => {
		await expect(
			db.findMany({ model: "user", where: [{ field: "name", value: "x" }] }),
		).rejects.toThrow("unsupported adapter call: user.findMany name");
		await expect(
			db.update({
				model: "session",
				where: [{ field: "id", value: "s" }],
				update: {},
			}),
		).rejects.toThrow("unsupported adapter call: session.update id");
	});

	it("rethrows errors other than NotFound", async () => {
		fake.store.getUser.mockRejectedValueOnce(
			new ConnectError("down", Code.Unavailable),
		);
		await expect(
			db.findOne({ model: "user", where: [{ field: "id", value: "u1" }] }),
		).rejects.toThrow("down");
	});
});

describe("grpcAdapter with Better Auth", () => {
	it("runs the magic-link flow end to end", async () => {
		const { client } = fakeStore();
		let url = "";
		const auth = betterAuth({
			baseURL: "http://localhost:3124",
			secret: "s".repeat(40),
			database: grpcAdapter(client),
			plugins: [
				magicLink({
					sendMagicLink: async (d) => {
						url = d.url;
					},
				}),
			],
		});
		await auth.api.signInMagicLink({
			body: { email: "B@x.com" },
			headers: new Headers(),
		});
		const token = new URL(url).searchParams.get("token") ?? "";
		const res = await auth.api.magicLinkVerify({
			query: { token },
			headers: new Headers(),
			asResponse: true,
		});
		const cookie = (res.headers.get("set-cookie") ?? "").split(";")[0];
		const headers = new Headers({ cookie });
		const session = await auth.api.getSession({ headers });
		expect(session?.user.email).toBe("b@x.com");
		expect(session?.user.id).toMatch(/^[A-Za-z0-9_-]{1,64}$/);
		const replay = await auth.api.magicLinkVerify({
			query: { token },
			headers: new Headers(),
			asResponse: true,
		});
		expect(replay.headers.get("set-cookie") ?? "").not.toContain(
			"session_token=",
		);
		await auth.api.signOut({ headers });
		expect(await auth.api.getSession({ headers })).toBeNull();
	});
});
