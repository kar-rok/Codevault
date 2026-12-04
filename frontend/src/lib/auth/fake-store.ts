import { createHash } from "node:crypto";
import { timestampDate, timestampFromDate } from "@bufbuild/protobuf/wkt";
import { type Client, Code, ConnectError } from "@connectrpc/connect";
import { vi } from "vitest";
import type { AuthStoreService } from "@/gen/codevault/auth/v1/auth_store_service_pb";

// In-memory AuthStore for tests: mirrors the backend's hashing and expiry.
export type Rec = Record<string, unknown>;
const notFound = () => new ConnectError("not found", Code.NotFound);
export const hash = (t: string) => createHash("sha256").update(t).digest("hex");
const now = () => timestampFromDate(new Date());

export function fakeStore() {
	const users = new Map<string, Rec>();
	const sessions = new Map<string, Rec>();
	const verifications = new Map<string, Rec>();
	const accounts = new Map<string, Rec>();
	const live = (r: Rec) => timestampDate(r.expiresAt as never) > new Date();
	const store = {
		createUser: vi.fn(async (r: Rec) => {
			const user = {
				...r,
				email: String(r.email).toLowerCase(),
				createdAt: now(),
				updatedAt: now(),
			};
			users.set(String(r.id), user);
			return { user };
		}),
		getUser: vi.fn(
			async ({ key }: { key: { case: string; value: string } }) => {
				const user = [...users.values()].find((u) => u[key.case] === key.value);
				if (!user) throw notFound();
				return { user };
			},
		),
		updateUser: vi.fn(async (r: Rec) => {
			const user = users.get(String(r.id));
			if (!user) throw notFound();
			for (const [k, v] of Object.entries(r)) if (v !== undefined) user[k] = v;
			return { user };
		}),
		createSession: vi.fn(async (r: Rec) => {
			if (!users.has(String(r.userId))) throw notFound();
			const session = {
				...r,
				token: hash(String(r.token)),
				createdAt: now(),
				updatedAt: now(),
			};
			sessions.set(String(r.id), session);
			return { session };
		}),
		getSessionByToken: vi.fn(async ({ token }: Rec) => {
			const session = [...sessions.values()].find(
				(s) => s.token === hash(String(token)) && live(s),
			);
			if (!session) throw notFound();
			return { session };
		}),
		listSessions: vi.fn(async ({ userId }: Rec) => ({
			sessions: [...sessions.values()].filter(
				(s) => s.userId === userId && live(s),
			),
		})),
		updateSession: vi.fn(async (r: Rec) => {
			const session = [...sessions.values()].find(
				(s) => s.token === hash(String(r.token)),
			);
			if (!session) throw notFound();
			for (const [k, v] of Object.entries(r))
				if (v !== undefined && k !== "token") session[k] = v;
			return { session };
		}),
		deleteSession: vi.fn(
			async ({ key }: { key: { case: string; value: string } }) => {
				let deleted = BigInt(0);
				for (const [id, s] of sessions) {
					if (
						key.case === "id" ? id === key.value : s.token === hash(key.value)
					) {
						sessions.delete(id);
						deleted++;
					}
				}
				return { deleted };
			},
		),
		deleteUserSessions: vi.fn(async ({ userId }: Rec) => {
			let deleted = BigInt(0);
			for (const [id, s] of sessions)
				if (s.userId === userId) {
					sessions.delete(id);
					deleted++;
				}
			return { deleted };
		}),
		createVerification: vi.fn(async (r: Rec) => {
			const verification = { ...r, createdAt: now(), updatedAt: now() };
			verifications.set(String(r.id), verification);
			return { verification };
		}),
		getVerification: vi.fn(async ({ identifier }: Rec) => {
			const verification = [...verifications.values()]
				.reverse()
				.find((v) => v.identifier === identifier && live(v));
			if (!verification) throw notFound();
			return { verification };
		}),
		deleteVerification: vi.fn(
			async ({ key }: { key: { case: string; value: string } }) => {
				let deleted = BigInt(0);
				for (const [id, v] of verifications)
					if (v[key.case] === key.value) {
						verifications.delete(id);
						deleted++;
					}
				return { deleted };
			},
		),
		createAccount: vi.fn(async (r: Rec) => {
			const account = { ...r, createdAt: now(), updatedAt: now() };
			accounts.set(String(r.id), account);
			return { account };
		}),
		listAccounts: vi.fn(async ({ userId }: Rec) => ({
			accounts: [...accounts.values()].filter((a) => a.userId === userId),
		})),
		checkEmailRateLimit: vi.fn(async (_req: Rec, _opts?: unknown) => ({
			allowed: true,
		})),
	};
	return {
		store,
		client: store as unknown as Client<typeof AuthStoreService>,
		sessions,
		verifications,
		users,
	};
}
