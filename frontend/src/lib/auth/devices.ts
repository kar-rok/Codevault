import "server-only";
import { timestampDate } from "@bufbuild/protobuf/wkt";
import { authStoreClient } from "@/lib/grpc/client";
import { isDemoEmail } from "./demo-account";
import { currentSession } from "./session";

// What the browser may see of a session: never its token or token hash.
export type Device = {
	id: string;
	createdAt: string;
	ipAddress: string;
	userAgent: string;
	current: boolean;
};

export async function listDevices(): Promise<Device[]> {
	const current = await currentSession();
	if (!current) return [];
	const { sessions } = await authStoreClient().listSessions({
		userId: current.user.id,
	});
	const now = Date.now();
	return sessions
		.filter((s) => !s.expiresAt || timestampDate(s.expiresAt).getTime() > now)
		.map((s) => ({
			id: s.id,
			createdAt: s.createdAt ? timestampDate(s.createdAt).toISOString() : "",
			ipAddress: s.ipAddress,
			userAgent: s.userAgent,
			current: s.id === current.session.id,
		}))
		.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

// Signs out another device of the signed-in user. Ownership is checked
// against the store, so a guessed id from another account does nothing. On
// the shared demo account it would sign another visitor out, so it never does.
export async function revokeDevice(id: string): Promise<boolean> {
	const current = await currentSession();
	if (!current || id === current.session.id) return false;
	if (isDemoEmail(current.user.email)) return false;
	const store = authStoreClient();
	const { sessions } = await store.listSessions({ userId: current.user.id });
	if (!sessions.some((s) => s.id === id)) return false;
	await store.deleteSession({ key: { case: "id", value: id } });
	return true;
}
