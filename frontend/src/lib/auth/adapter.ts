import "server-only";
import type { MessageInitShape } from "@bufbuild/protobuf";
import {
	type Timestamp,
	timestampDate,
	timestampFromDate,
} from "@bufbuild/protobuf/wkt";
import { type Client, Code, ConnectError } from "@connectrpc/connect";
import {
	type CleanedWhere,
	type CustomAdapter,
	createAdapterFactory,
} from "better-auth/adapters";
import type {
	Account,
	AuthStoreService,
	Session,
	TwoFactor,
	TwoFactorGuardSchema,
	User,
	Verification,
} from "@/gen/codevault/auth/v1/auth_store_service_pb";

type AuthStore = Client<typeof AuthStoreService>;
type Row = Record<string, unknown>;

const MAX_PENDING_VERIFICATIONS = 1000;

export function grpcAdapter(client: AuthStore) {
	return createAdapterFactory({
		config: {
			adapterId: "grpc",
			adapterName: "gRPC auth store",
			supportsNumericIds: false,
			supportsDates: true,
			supportsBooleans: true,
			supportsJSON: false,
			transaction: false,
		},
		adapter: () => storeAdapter(client),
	});
}

function storeAdapter(client: AuthStore): CustomAdapter {
	const verifications = new VerificationCache();
	return {
		async create({ model, data }) {
			const row = await createRow(client, model, data);
			if (model === "verification") verifications.remember(row);
			return row as typeof data;
		},
		async findOne({ model, where }) {
			const row = await findOneRow(client, model, where);
			if (model === "verification") verifications.remember(row);
			return row as never;
		},
		async findMany({ model, where = [] }) {
			const rows = await findManyRows(client, model, where);
			if (model === "verification")
				for (const r of rows) verifications.remember(r);
			return rows as never[];
		},
		async update({ model, where, update }) {
			return (await updateRow(client, model, where, update as Row)) as never;
		},
		async incrementOne({ model, where, increment, set }) {
			if (model !== "twoFactor")
				throw unsupported(model, "incrementOne", where);
			return (await incrementTwoFactor(
				client,
				where,
				increment,
				(set ?? {}) as Row,
			)) as never;
		},
		async updateMany({ model, where }) {
			throw unsupported(model, "updateMany", where);
		},
		async delete({ model, where }) {
			await deleteRow(client, model, where);
		},
		async deleteMany({ model, where }) {
			return deleteRows(client, model, where);
		},
		async consumeOne({ model, where }) {
			if (model !== "verification" || shape(where) !== "id") {
				throw unsupported(model, "consumeOne", where);
			}
			return (await consumeVerification(
				client,
				verifications,
				String(where[0].value),
			)) as never;
		},
		async count({ model, where }) {
			throw unsupported(model, "count", where ?? []);
		},
	};
}

function shape(where: CleanedWhere[]): string {
	return where
		.map((w) => {
			const op = w.operator === "eq" ? "" : `:${w.operator}`;
			const or = w.connector === "OR" ? "|OR" : "";
			return `${w.field}${op}${or}`;
		})
		.join(",");
}

function unsupported(model: string, op: string, where: CleanedWhere[]): Error {
	return new Error(`unsupported adapter call: ${model}.${op} ${shape(where)}`);
}

function value(where: CleanedWhere[], field: string): string {
	return String(where.find((w) => w.field === field)?.value ?? "");
}

async function orNull<T>(call: Promise<T>): Promise<T | null> {
	try {
		return await call;
	} catch (err) {
		if (ConnectError.from(err).code === Code.NotFound) return null;
		throw err;
	}
}

function toTimestamp(v: unknown): Timestamp | undefined {
	if (v === undefined || v === null) return undefined;
	return timestampFromDate(v instanceof Date ? v : new Date(String(v)));
}

function toDate(ts: Timestamp | undefined): Date | null {
	return ts ? timestampDate(ts) : null;
}

function str(v: unknown): string {
	return v === undefined || v === null ? "" : String(v);
}

function optionalStr(v: unknown): string | undefined {
	return v === undefined ? undefined : str(v);
}

function userRow(u: User | undefined): Row | null {
	if (!u) return null;
	return {
		id: u.id,
		name: u.name,
		email: u.email,
		emailVerified: u.emailVerified,
		image: u.image || null,
		twoFactorEnabled: u.twoFactorEnabled,
		demoExpiresAt: toDate(u.demoExpiresAt),
		createdAt: toDate(u.createdAt),
		updatedAt: toDate(u.updatedAt),
	};
}

// The store returns the hash of the token. Better Auth reuses session.token
// from lookups (cookies, refresh, delete), so when the raw token is known it
// replaces the hash.
function sessionRow(s: Session | undefined, rawToken?: string): Row | null {
	if (!s) return null;
	return {
		id: s.id,
		userId: s.userId,
		token: rawToken ?? s.token,
		expiresAt: toDate(s.expiresAt),
		ipAddress: s.ipAddress || null,
		userAgent: s.userAgent || null,
		createdAt: toDate(s.createdAt),
		updatedAt: toDate(s.updatedAt),
	};
}

function verificationRow(v: Verification | undefined): Row | null {
	if (!v) return null;
	return {
		id: v.id,
		identifier: v.identifier,
		value: v.value,
		expiresAt: toDate(v.expiresAt),
		createdAt: toDate(v.createdAt),
		updatedAt: toDate(v.updatedAt),
	};
}

function accountRow(a: Account): Row {
	return {
		id: a.id,
		userId: a.userId,
		accountId: a.accountId,
		providerId: a.providerId,
		accessToken: a.accessToken || null,
		refreshToken: a.refreshToken || null,
		idToken: a.idToken || null,
		accessTokenExpiresAt: toDate(a.accessTokenExpiresAt),
		refreshTokenExpiresAt: toDate(a.refreshTokenExpiresAt),
		scope: a.scope || null,
		password: a.password || null,
		createdAt: toDate(a.createdAt),
		updatedAt: toDate(a.updatedAt),
	};
}

function twoFactorRow(t: TwoFactor | undefined): Row | null {
	if (!t) return null;
	return {
		id: t.id,
		userId: t.userId,
		secret: t.secret,
		backupCodes: t.backupCodes,
		verified: t.verified,
		failedVerificationCount: t.failedVerificationCount,
		lockedUntil: toDate(t.lockedUntil),
	};
}

async function createRow(
	client: AuthStore,
	model: string,
	d: Row,
): Promise<Row | null> {
	switch (model) {
		case "user":
			return userRow(
				(
					await client.createUser({
						id: str(d.id),
						name: str(d.name),
						email: str(d.email),
						emailVerified: Boolean(d.emailVerified),
						image: str(d.image),
						demoExpiresAt: toTimestamp(d.demoExpiresAt),
					})
				).user,
			);
		case "session":
			return sessionRow(
				(
					await client.createSession({
						id: str(d.id),
						userId: str(d.userId),
						token: str(d.token),
						expiresAt: toTimestamp(d.expiresAt),
						ipAddress: str(d.ipAddress),
						userAgent: str(d.userAgent),
					})
				).session,
				str(d.token),
			);
		case "verification":
			return verificationRow(
				(
					await client.createVerification({
						id: str(d.id),
						identifier: str(d.identifier),
						value: str(d.value),
						expiresAt: toTimestamp(d.expiresAt),
					})
				).verification,
			);
		case "account": {
			const res = await client.createAccount({
				id: str(d.id),
				userId: str(d.userId),
				accountId: str(d.accountId),
				providerId: str(d.providerId),
				accessToken: str(d.accessToken),
				refreshToken: str(d.refreshToken),
				idToken: str(d.idToken),
				accessTokenExpiresAt: toTimestamp(d.accessTokenExpiresAt),
				refreshTokenExpiresAt: toTimestamp(d.refreshTokenExpiresAt),
				scope: str(d.scope),
				password: str(d.password),
			});
			return res.account ? accountRow(res.account) : null;
		}
		case "twoFactor":
			return twoFactorRow(
				(
					await client.createTwoFactor({
						id: str(d.id),
						userId: str(d.userId),
						secret: str(d.secret),
						backupCodes: str(d.backupCodes),
						verified: d.verified === undefined ? true : Boolean(d.verified),
					})
				).twoFactor,
			);
	}
	throw unsupported(model, "create", []);
}

async function findOneRow(
	client: AuthStore,
	model: string,
	where: CleanedWhere[],
): Promise<Row | null> {
	const key = `${model}.${shape(where)}`;
	switch (key) {
		case "user.id":
		case "user.email": {
			const field = shape(where) as "id" | "email";
			const res = await orNull(
				client.getUser({ key: { case: field, value: value(where, field) } }),
			);
			return userRow(res?.user);
		}
		case "session.token":
			return findSessionByToken(client, value(where, "token"));
		case "verification.identifier": {
			const res = await orNull(
				client.getVerification({ identifier: value(where, "identifier") }),
			);
			return verificationRow(res?.verification);
		}
		// Credential (password) lookup: 2FA asks whether to demand a password.
		// We have no password accounts, so this is normally empty.
		case "account.userId,providerId,accountId": {
			const { accounts } = await client.listAccounts({
				userId: value(where, "userId"),
			});
			const match = accounts.find(
				(a) =>
					a.providerId === value(where, "providerId") &&
					a.accountId === value(where, "accountId"),
			);
			return match ? accountRow(match) : null;
		}
		case "twoFactor.userId": {
			const res = await orNull(
				client.getTwoFactorByUser({ userId: value(where, "userId") }),
			);
			return twoFactorRow(res?.twoFactor);
		}
	}
	const guard = twoFactorGuard(model, where);
	if (guard) {
		const res = await orNull(
			client.getTwoFactor({ id: value(where, "id"), guard }),
		);
		return twoFactorRow(res?.twoFactor);
	}
	throw unsupported(model, "findOne", where);
}

async function findSessionByToken(
	client: AuthStore,
	token: string,
): Promise<Row | null> {
	const res = await orNull(client.getSessionByToken({ token }));
	return sessionRow(res?.session, token);
}

function present(row: Row | null): Row[] {
	return row ? [row] : [];
}

async function findManyRows(
	client: AuthStore,
	model: string,
	where: CleanedWhere[],
): Promise<Row[]> {
	switch (`${model}.${shape(where)}`) {
		// The store only returns unexpired sessions, so the expiry filter holds.
		// Listed sessions carry the token hash, not the raw token: never revoke
		// them by token (the store would hash it again and miss). Revoke by id.
		case "session.userId":
		case "session.userId,expiresAt:gt": {
			const res = await client.listSessions({ userId: value(where, "userId") });
			return res.sessions.map((s) => sessionRow(s) as Row);
		}
		case "session.token":
			return present(await findSessionByToken(client, value(where, "token")));
		// The store returns the latest unexpired row, which is what the
		// createdAt-desc limit-1 query asks for.
		case "verification.identifier":
			return present(await findOneRow(client, model, where));
		// Expired-row cleanup: the store never returns expired rows.
		case "verification.expiresAt:lt":
			return [];
		case "account.userId": {
			const res = await client.listAccounts({ userId: value(where, "userId") });
			return res.accounts.map(accountRow);
		}
		// Unlinking: Better Auth reads the row before deleting it.
		case "account.id": {
			const res = await orNull(client.getAccount({ id: value(where, "id") }));
			return res?.account ? [accountRow(res.account)] : [];
		}
		// OAuth sign-in. Better Auth joins the user itself, by a user.id lookup.
		case "account.providerId,accountId": {
			const res = await client.findAccountsByProvider({
				providerId: value(where, "providerId"),
				accountId: value(where, "accountId"),
			});
			return res.accounts.map(accountRow);
		}
	}
	throw unsupported(model, "findMany", where);
}

async function updateRow(
	client: AuthStore,
	model: string,
	where: CleanedWhere[],
	u: Row,
): Promise<Row | null> {
	switch (`${model}.${shape(where)}`) {
		case "user.id": {
			const res = await orNull(
				client.updateUser({
					id: value(where, "id"),
					name: optionalStr(u.name),
					email: optionalStr(u.email),
					emailVerified:
						u.emailVerified === undefined
							? undefined
							: Boolean(u.emailVerified),
					image: optionalStr(u.image),
					twoFactorEnabled:
						u.twoFactorEnabled === undefined
							? undefined
							: Boolean(u.twoFactorEnabled),
				}),
			);
			return userRow(res?.user);
		}
		case "session.token": {
			const token = value(where, "token");
			const res = await orNull(
				client.updateSession({
					token,
					expiresAt: toTimestamp(u.expiresAt),
					ipAddress: optionalStr(u.ipAddress),
					userAgent: optionalStr(u.userAgent),
				}),
			);
			return sessionRow(res?.session, token);
		}
		case "account.id": {
			const res = await orNull(
				client.updateAccount({
					id: value(where, "id"),
					accessToken: optionalStr(u.accessToken),
					refreshToken: optionalStr(u.refreshToken),
					idToken: optionalStr(u.idToken),
					accessTokenExpiresAt: toTimestamp(u.accessTokenExpiresAt),
					refreshTokenExpiresAt: toTimestamp(u.refreshTokenExpiresAt),
					scope: optionalStr(u.scope),
				}),
			);
			return res?.account ? accountRow(res.account) : null;
		}
		case "twoFactor.id": {
			const res = await orNull(
				client.updateTwoFactor({
					id: value(where, "id"),
					...twoFactorChanges(u),
				}),
			);
			return twoFactorRow(res?.twoFactor);
		}
	}
	throw unsupported(model, "update", where);
}

async function deleteRow(
	client: AuthStore,
	model: string,
	where: CleanedWhere[],
): Promise<void> {
	switch (`${model}.${shape(where)}`) {
		case "session.id":
		case "session.token": {
			const field = shape(where) as "id" | "token";
			await client.deleteSession({
				key: { case: field, value: value(where, field) },
			});
			return;
		}
		case "verification.id":
		case "verification.identifier": {
			const field = shape(where) as "id" | "identifier";
			await client.deleteVerification({
				key: { case: field, value: value(where, field) },
			});
			return;
		}
		case "account.id":
			await client.deleteAccount({ id: value(where, "id") });
			return;
		case "twoFactor.userId":
			await client.deleteTwoFactor({ userId: value(where, "userId") });
			return;
	}
	throw unsupported(model, "delete", where);
}

async function deleteRows(
	client: AuthStore,
	model: string,
	where: CleanedWhere[],
): Promise<number> {
	switch (`${model}.${shape(where)}`) {
		case "session.userId": {
			const res = await client.deleteUserSessions({
				userId: value(where, "userId"),
			});
			return Number(res.deleted);
		}
		case "session.token:in": {
			const tokens = (where[0].value as string[]) ?? [];
			const results = await Promise.all(
				tokens.map((token) =>
					client.deleteSession({ key: { case: "token", value: token } }),
				),
			);
			return results.reduce((sum, r) => sum + Number(r.deleted), 0);
		}
		case "verification.identifier": {
			const res = await client.deleteVerification({
				key: { case: "identifier", value: value(where, "identifier") },
			});
			return Number(res.deleted);
		}
		// Expired rows are never returned by the store, and consuming a
		// verification removes its whole identifier, so neither cleanup
		// changes what Better Auth can read.
		case "verification.expiresAt:lt":
		case "verification.identifier,id:ne,createdAt:lte":
			return 0;
	}
	throw unsupported(model, "deleteMany", where);
}

type Guard = MessageInitShape<typeof TwoFactorGuardSchema>;

// The two-factor plugin reads and swaps rows by id, optionally only while
// they are in an expected state (backup codes unchanged, enough failures,
// lock expired). Each enumerated shape maps to a store guard.
function twoFactorGuard(model: string, where: CleanedWhere[]): Guard | null {
	if (model !== "twoFactor") return null;
	const operand = (field: string) =>
		where.find((w) => w.field === field)?.value;
	switch (shape(where)) {
		case "id":
			return {};
		case "id,backupCodes":
			return { backupCodes: value(where, "backupCodes") };
		case "id,failedVerificationCount:gte":
			return {
				minFailedVerificationCount: Number(operand("failedVerificationCount")),
			};
		case "id,lockedUntil:lte":
			return { lockedUntilNotAfter: toTimestamp(operand("lockedUntil")) };
	}
	return null;
}

function twoFactorChanges(u: Row) {
	return {
		secret: optionalStr(u.secret),
		backupCodes: optionalStr(u.backupCodes),
		verified: u.verified === undefined ? undefined : Boolean(u.verified),
		failedVerificationCount:
			u.failedVerificationCount === undefined
				? undefined
				: Number(u.failedVerificationCount),
		lockedUntil: toTimestamp(u.lockedUntil),
		clearLockedUntil: u.lockedUntil === null,
	};
}

// Native, so the store applies the increment and the guard in one statement
// instead of the factory's read-then-compare-and-swap fallback.
async function incrementTwoFactor(
	client: AuthStore,
	where: CleanedWhere[],
	increment: Record<string, number>,
	set: Row,
): Promise<Row | null> {
	const guard = twoFactorGuard("twoFactor", where);
	const fields = Object.keys(increment);
	if (!guard || fields.some((f) => f !== "failedVerificationCount"))
		throw unsupported("twoFactor", "incrementOne", where);
	const res = await orNull(
		client.updateTwoFactor({
			id: value(where, "id"),
			guard,
			...twoFactorChanges(set),
			failedVerificationIncrement: increment.failedVerificationCount ?? 0,
		}),
	);
	return twoFactorRow(res?.twoFactor);
}

// Better Auth consumes a verification by id right after reading it by
// identifier; the store has no lookup by id, so the read row is kept briefly.
// The delete by id is the atomic step: only the caller whose delete removed
// the row gets it back, so a magic link redeems once even across instances.
// Consuming then invalidates the rest of the identifier.
async function consumeVerification(
	client: AuthStore,
	cache: VerificationCache,
	id: string,
): Promise<Row | null> {
	const row = cache.take(id);
	const res = await client.deleteVerification({
		key: { case: "id", value: id },
	});
	if (!row || res.deleted !== BigInt(1)) return null;
	// The row is already consumed; failing to clear its siblings must not
	// fail the sign-in. They expire and are swept.
	try {
		await client.deleteVerification({
			key: { case: "identifier", value: str(row.identifier) },
		});
	} catch {}
	return row;
}

// Bounded so a flood of verify attempts cannot grow memory. If a row is
// evicted between its read and its consume, that link fails (it is deleted
// and null is returned) and the user requests a new one; acceptable, since
// it takes over MAX_PENDING_VERIFICATIONS concurrent verifies in one process.
class VerificationCache {
	private rows = new Map<string, Row>();

	remember(row: Row | null) {
		if (!row) return;
		const id = str(row.id);
		this.rows.delete(id);
		this.rows.set(id, row);
		if (this.rows.size > MAX_PENDING_VERIFICATIONS) {
			const oldest = this.rows.keys().next().value;
			if (oldest !== undefined) this.rows.delete(oldest);
		}
	}

	take(id: string): Row | null {
		const row = this.rows.get(id) ?? null;
		this.rows.delete(id);
		return row;
	}
}
