import {
	act,
	fireEvent,
	render,
	screen,
	waitFor,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import en from "@/i18n/dictionaries/en.json";
import type { Device } from "@/lib/auth/devices";

// Every server call waits until the test settles it.
type Call = { name: string; args: unknown[]; settle: (v: unknown) => void };
const { calls, deferred } = vi.hoisted(() => {
	const calls: Call[] = [];
	const deferred =
		(name: string) =>
		(...args: unknown[]) =>
			new Promise((settle) => calls.push({ name, args, settle }));
	return { calls, deferred };
});
const last = (name: string) => {
	const call = calls.findLast((c) => c.name === name);
	if (!call) throw new Error(`${name} was not called`);
	return call;
};

vi.mock("@/app/actions/sessions", () => ({
	revokeDeviceAction: deferred("revoke"),
}));
vi.mock("@/app/actions/connected-apps", () => ({
	unlinkProviderAction: deferred("unlink"),
}));
vi.mock("@/app/actions/account", () => ({
	replyTicketAction: deferred("reply"),
	closeTicketAction: deferred("close"),
	createTicketAction: deferred("create"),
	updateNameAction: deferred("name"),
}));
vi.mock("@/lib/assets/avatar", () => ({ uploadAvatar: deferred("avatar") }));
vi.mock("@/app/actions/keys", () => ({
	revealKey: deferred("reveal"),
	returnKey: deferred("return"),
}));
const refresh = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh }) }));
vi.mock("@/lib/auth/auth-client", () => ({
	authClient: {
		twoFactor: {
			disable: deferred("disable"),
			enable: deferred("enable"),
			verifyTotp: deferred("verify"),
		},
	},
}));

const { DeviceList } = await import("./DeviceList");
const { ConnectedAppRow } = await import("./ConnectedAppRow");
const { TicketThread } = await import("./TicketForms");
const { ProfileCard } = await import("./ProfileForms");
const { TwoFactorSettings } = await import("./TwoFactorSettings");
const { KeyCard } = await import("@/components/keys/KeyCard");

const t = en.account;

// React keeps optimistic state until every pending action settles.
afterEach(async () => {
	await act(async () => {
		for (const c of calls) c.settle({ ok: false, error: "failed" });
	});
});
beforeEach(() => {
	calls.length = 0;
	refresh.mockReset();
});

describe("revoking a session", () => {
	const devices: Device[] = [
		{
			id: "s1",
			createdAt: "2026-12-01T10:00:00Z",
			ipAddress: "1.1.1.1",
			userAgent: "Phone",
			current: false,
		},
		{
			id: "s2",
			createdAt: "2026-12-02T10:00:00Z",
			ipAddress: "2.2.2.2",
			userAgent: "Laptop",
			current: true,
		},
	];

	it("removes the row before the action resolves", async () => {
		render(<DeviceList devices={devices} t={t} />);
		await userEvent.click(
			screen.getByRole("button", { name: t.loginHistoryRevoke }),
		);
		expect(screen.queryByText(/Phone/)).toBeNull();
		expect((last("revoke").args[0] as FormData).get("id")).toBe("s1");
		await act(async () => last("revoke").settle({ ok: true }));
		expect(screen.getByText(/Laptop/)).toBeInTheDocument();
	});

	it("brings it back when refused", async () => {
		render(<DeviceList devices={devices} t={t} />);
		await userEvent.click(
			screen.getByRole("button", { name: t.loginHistoryRevoke }),
		);
		await act(async () => last("revoke").settle({ ok: false }));
		expect(screen.getByText(/Phone/)).toBeInTheDocument();
		expect(screen.getByRole("alert")).toHaveTextContent(t.actionFailed);
	});
});

describe("unlinking a connected app", () => {
	const row = () =>
		render(
			<ul>
				<ConnectedAppRow
					provider="github"
					name="GitHub"
					accountId="acc-1"
					t={t}
					callbackURL="/en/account/settings/connected-apps"
					demo={false}
				/>
			</ul>,
		);
	const disconnect = () =>
		screen.getByRole("button", { name: `${t.disconnect} GitHub` });

	it("shows it unlinked before the action resolves", async () => {
		row();
		await userEvent.click(disconnect());
		expect(screen.queryByText(t.connected)).toBeNull();
		expect(
			screen.getByRole("button", { name: `${t.connect} GitHub` }),
		).toBeInTheDocument();
		expect((last("unlink").args[0] as FormData).get("accountId")).toBe("acc-1");
	});

	it("relinks it when refused", async () => {
		row();
		await userEvent.click(disconnect());
		await act(async () => last("unlink").settle({ ok: false }));
		expect(screen.getByText(t.connected)).toBeInTheDocument();
		expect(screen.getByRole("alert")).toHaveTextContent(t.actionFailed);
	});
});

describe("replying to a ticket", () => {
	const thread = () =>
		render(
			<TicketThread
				t={t}
				id="tkt-1"
				closed={false}
				messages={[
					{
						author: "support",
						body: "How can we help?",
						createdAt: "2026-12-01T10:00:00Z",
					},
				]}
			/>,
		);
	const send = async (text: string) => {
		fireEvent.change(screen.getByLabelText(t.reply), {
			target: { value: text },
		});
		await act(async () => {
			fireEvent.click(screen.getByRole("button", { name: t.send }));
		});
	};

	it("appends the reply before the action resolves, with pending feedback", async () => {
		thread();
		await send("My key does not work");
		expect(screen.getAllByRole("listitem")).toHaveLength(2);
		expect(screen.getByText("My key does not work")).toBeInTheDocument();
		expect(screen.getByRole("button", { name: t.sending })).toBeDisabled();
	});

	it("drops it again when refused", async () => {
		thread();
		await send("My key does not work");
		await act(async () => last("reply").settle({ error: "failed" }));
		expect(screen.queryByText("My key does not work")).toBeNull();
		expect(screen.getByRole("alert")).toHaveTextContent(t.ticketErrors.failed);
	});
});

describe("saving the profile name", () => {
	const save = async (name: string) => {
		fireEvent.change(screen.getByLabelText(t.displayName), {
			target: { value: name },
		});
		await act(async () => {
			fireEvent.click(screen.getAllByRole("button", { name: t.save })[0]);
		});
	};

	it("shows the new name before the action resolves", async () => {
		render(<ProfileCard t={t} name="Ann" image={null} />);
		await save("Bea");
		expect(screen.getByText("Bea")).toBeInTheDocument();
		expect(screen.getByRole("button", { name: t.saving })).toBeDisabled();
	});

	it("shows the old name again when refused", async () => {
		render(<ProfileCard t={t} name="Ann" image={null} />);
		await save("Bea");
		await act(async () => last("name").settle({ error: "failed" }));
		expect(screen.getByText("Ann")).toBeInTheDocument();
		expect(screen.getByRole("alert")).toHaveTextContent(t.actionFailed);
	});
});

describe("turning two-factor off", () => {
	it("flips the switch before the server answers, and refreshes after", async () => {
		render(<TwoFactorSettings enabled labels={t} />);
		await userEvent.click(screen.getByRole("button", { name: t.mfaTurnOff }));
		expect(
			screen.getByRole("button", { name: t.mfaTurnOn }),
		).toBeInTheDocument();
		await act(async () => last("disable").settle({ data: {}, error: null }));
		expect(
			screen.getByRole("button", { name: t.mfaTurnOn }),
		).toBeInTheDocument();
		expect(refresh).toHaveBeenCalled();
	});

	it("flips back when refused", async () => {
		render(<TwoFactorSettings enabled labels={t} />);
		await userEvent.click(screen.getByRole("button", { name: t.mfaTurnOff }));
		await act(async () =>
			last("disable").settle({ data: null, error: { status: 400 } }),
		);
		expect(
			screen.getByRole("button", { name: t.mfaTurnOff }),
		).toBeInTheDocument();
		expect(screen.getByRole("alert")).toHaveTextContent(t.mfaError);
	});
});

describe("revealing a key", () => {
	const key = {
		id: "k1",
		productName: "Hades",
		vendor: "s",
		unitCents: 1000,
		state: "unrevealed" as const,
		code: "",
		refundCents: 1000,
		refundTo: "wallet" as const,
		refundOwed: false,
		imageKey: null,
	};

	it("shows the pending state on the pressed button, then the key", async () => {
		render(
			<KeyCard
				keyView={key}
				owner={{ orderId: "o-1" }}
				lang="en"
				labels={en.keys}
			/>,
		);
		await userEvent.click(screen.getByRole("button", { name: en.keys.reveal }));
		expect(
			screen.getByRole("button", { name: en.keys.revealing }),
		).toBeDisabled();
		await act(async () =>
			last("reveal").settle({ ...key, state: "revealed", code: "AAAA-BBBB" }),
		);
		await waitFor(() =>
			expect(screen.getByText("AAAA-BBBB")).toBeInTheDocument(),
		);
	});

	it("returning shows its pending state and recovers on failure", async () => {
		render(
			<KeyCard
				keyView={key}
				owner={{ orderId: "o-1" }}
				lang="en"
				labels={en.keys}
			/>,
		);
		await userEvent.click(screen.getByRole("button", { name: en.keys.return }));
		await userEvent.click(
			screen.getByRole("button", { name: en.keys.confirm }),
		);
		expect(
			screen.getByRole("button", { name: en.keys.returning }),
		).toBeDisabled();
		await act(async () => last("return").settle({ error: "failed" }));
		expect(screen.getByRole("button", { name: en.keys.return })).toBeEnabled();
		expect(screen.getByRole("alert")).toHaveTextContent(en.keys.error);
	});
});
