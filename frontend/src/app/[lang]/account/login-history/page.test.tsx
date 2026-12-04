import { timestampFromDate } from "@bufbuild/protobuf/wkt";
import { render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import en from "@/i18n/dictionaries/en.json";

const HASH = "a".repeat(64);
let current = {
	user: { id: "u1", email: "a@b.lt", name: "Ann" },
	session: { id: "s-current", token: "raw-current-token" },
};
const store = vi.hoisted(() => ({
	listSessions: vi.fn(),
	deleteSession: vi.fn(async () => ({})),
}));
vi.mock("@/lib/grpc/client", () => ({ authStoreClient: () => store }));
vi.mock("@/lib/auth/session", () => ({
	currentSession: async () => current,
	getSession: async () => current.user,
}));
const ann = current;
const demo = {
	user: { id: "u1", email: "test@codevault", name: "Test user" },
	session: { id: "s-current", token: "raw-current-token" },
};
vi.mock("next/headers", () => ({
	headers: async () =>
		new Headers({ "x-pathname": "/en/account/login-history" }),
}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("next/navigation", () => ({
	notFound: () => {
		throw new Error("NEXT_NOT_FOUND");
	},
	redirect: (to: string) => {
		throw new Error(`REDIRECT ${to}`);
	},
}));

const { default: LoginHistory } = await import("./page");
const { revokeDevice } = await import("@/lib/auth/devices");

const session = (id: string, at: string, ip: string, ua: string) => ({
	id,
	userId: "u1",
	token: HASH,
	ipAddress: ip,
	userAgent: ua,
	createdAt: timestampFromDate(new Date(at)),
	expiresAt: timestampFromDate(new Date(Date.now() + 86_400_000)),
});

beforeEach(() => {
	vi.clearAllMocks();
	current = ann;
	store.listSessions.mockResolvedValue({
		sessions: [
			session("s-current", "2026-12-02T10:00:00Z", "203.0.113.7", "Firefox"),
			session("s-other", "2026-12-01T09:00:00Z", "198.51.100.2", "Safari"),
		],
	});
});

describe("login history", () => {
	it("lists sessions, marks this device, and never renders a token", async () => {
		const { container } = render(
			await LoginHistory({ params: Promise.resolve({ lang: "en" }) } as never),
		);
		expect(store.listSessions).toHaveBeenCalledWith({ userId: "u1" });
		expect(screen.getByText(/203\.0\.113\.7/)).toBeInTheDocument();
		expect(screen.getByText(/Safari/)).toBeInTheDocument();
		expect(screen.getAllByText(en.account.loginHistoryThisDevice)).toHaveLength(
			1,
		);
		expect(
			screen.getAllByRole("button", { name: en.account.loginHistoryRevoke }),
		).toHaveLength(1);
		expect(container.innerHTML).not.toContain(HASH);
		expect(container.innerHTML).not.toContain("raw-current-token");
	});

	it("revokes only another session of the same user", async () => {
		expect(await revokeDevice("s-other")).toBe(true);
		expect(store.deleteSession).toHaveBeenCalledWith({
			key: { case: "id", value: "s-other" },
		});
	});

	it("the shared demo account says so and offers no sign-out", async () => {
		current = demo;
		render(
			await LoginHistory({ params: Promise.resolve({ lang: "en" }) } as never),
		);
		expect(screen.getByText(en.account.loginHistoryShared)).toBeInTheDocument();
		expect(
			screen.queryAllByRole("button", { name: en.account.loginHistoryRevoke }),
		).toHaveLength(0);
	});

	it("the shared demo account cannot revoke another session", async () => {
		current = demo;
		expect(await revokeDevice("s-other")).toBe(false);
		expect(store.deleteSession).not.toHaveBeenCalled();
	});

	it("refuses foreign or current session ids", async () => {
		expect(await revokeDevice("s-someone-else")).toBe(false);
		expect(await revokeDevice("s-current")).toBe(false);
		expect(store.deleteSession).not.toHaveBeenCalled();
	});
});
