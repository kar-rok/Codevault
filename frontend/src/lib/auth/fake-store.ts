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
	const twoFactors = new Map<string, Rec>();
	const guardHolds = (row: Rec, guard: Rec = {}) =>
		(guard.backupCodes === undefined ||
			row.backupCodes === guard.backupCodes) &&
		(guard.minFailedVerificationCount === undefined ||
			Number(row.failedVerificationCount ?? 0) >=
				Number(guard.minFailedVerificationCount)) &&
		(guard.lockedUntilNotAfter === undefined ||
			(row.lockedUntil !== undefined &&
				timestampDate(row.lockedUntil as never) <=
					timestampDate(guard.lockedUntilNotAfter as never)));
	const live = (r: Rec) => timestampDate(r.expiresAt as never) > new Date();
	const store = {
		createUser: vi.fn(async (r: Rec) => {
			const user = {
				twoFactorEnabled: false,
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
		findAccountsByProvider: vi.fn(async ({ providerId, accountId }: Rec) => ({
			accounts: [...accounts.values()]
				.filter((a) => a.providerId === providerId && a.accountId === accountId)
				.slice(0, 2),
		})),
		getAccount: vi.fn(async ({ id }: Rec) => {
			const account = accounts.get(String(id));
			if (!account) throw notFound();
			return { account };
		}),
		updateAccount: vi.fn(async (r: Rec) => {
			const account = accounts.get(String(r.id));
			if (!account) throw notFound();
			for (const [k, v] of Object.entries(r))
				if (v !== undefined) account[k] = v;
			return { account };
		}),
		deleteAccount: vi.fn(async ({ id }: Rec) => ({
			deleted: BigInt(accounts.delete(String(id)) ? 1 : 0),
		})),
		createTwoFactor: vi.fn(async (r: Rec) => {
			if (!users.has(String(r.userId))) throw notFound();
			const twoFactor = { failedVerificationCount: 0, ...r };
			twoFactors.set(String(r.id), twoFactor);
			return { twoFactor };
		}),
		getTwoFactorByUser: vi.fn(async ({ userId }: Rec) => {
			const twoFactor = [...twoFactors.values()].find(
				(t) => t.userId === userId,
			);
			if (!twoFactor) throw notFound();
			return { twoFactor };
		}),
		getTwoFactor: vi.fn(async ({ id, guard }: Rec) => {
			const twoFactor = twoFactors.get(String(id));
			if (!twoFactor || !guardHolds(twoFactor, guard as Rec)) throw notFound();
			return { twoFactor };
		}),
		updateTwoFactor: vi.fn(async (r: Rec) => {
			const twoFactor = twoFactors.get(String(r.id));
			if (!twoFactor || !guardHolds(twoFactor, r.guard as Rec))
				throw notFound();
			for (const k of ["secret", "backupCodes", "verified", "lockedUntil"])
				if (r[k] !== undefined) twoFactor[k] = r[k];
			if (r.clearLockedUntil) delete twoFactor.lockedUntil;
			if (r.failedVerificationCount !== undefined)
				twoFactor.failedVerificationCount = r.failedVerificationCount;
			twoFactor.failedVerificationCount =
				Number(twoFactor.failedVerificationCount ?? 0) +
				Number(r.failedVerificationIncrement ?? 0);
			return { twoFactor };
		}),
		deleteTwoFactor: vi.fn(async ({ userId }: Rec) => {
			let deleted = BigInt(0);
			for (const [id, t] of twoFactors)
				if (t.userId === userId) {
					twoFactors.delete(id);
					deleted++;
				}
			return { deleted };
		}),
		provisionDemoUser: vi.fn(async (_r: Rec) => ({})),
		deleteDemoUser: vi.fn(async ({ userId }: Rec) => {
			const user = users.get(String(userId));
			if (!user?.demoExpiresAt) return { deleted: BigInt(0) };
			users.delete(String(userId));
			for (const [id, s] of sessions)
				if (s.userId === userId) sessions.delete(id);
			return { deleted: BigInt(1) };
		}),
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
		accounts,
		twoFactors,
	};
}
