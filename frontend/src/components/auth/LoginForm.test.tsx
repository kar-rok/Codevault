import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { StrictMode, useEffect, useRef } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import en from "@/i18n/dictionaries/en.json";
import { expectNoAxeViolations } from "../../../test/axe";

const push = vi.fn();
const refresh = vi.fn();
const magicLink = vi.fn();
const authFetch = vi.fn();
const social = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ push, refresh }) }));
// Like next/script with the script already loaded: onReady fires once per
// mount, guarded by a ref, so Strict Mode's effect re-run does not repeat it.
vi.mock("next/script", () => ({
	default: ({ onReady }: { onReady?: () => void }) => {
		const called = useRef(false);
		useEffect(() => {
			if (called.current) return;
			called.current = true;
			onReady?.();
		}, [onReady]);
		return null;
	},
}));
vi.mock("@/lib/auth/auth-client", () => ({
	authClient: {
		signIn: {
			magicLink: (...a: unknown[]) => magicLink(...a),
			social: (...a: unknown[]) => social(...a),
		},
		$fetch: (...a: unknown[]) => authFetch(...a),
	},
}));

const { LoginForm } = await import("./LoginForm");

// Strict Mode, as in `next dev`: effects run, clean up and run again.
const setup = (props: Partial<Parameters<typeof LoginForm>[0]> = {}) =>
	render(
		<StrictMode>
			<LoginForm
				labels={en.auth}
				lang="en"
				mode="login"
				next="/en/account/keys"
				turnstileSiteKey="site-key"
				{...props}
			/>
		</StrictMode>,
	);

// Fake Turnstile API: render injects the hidden response input, as the real one does.
let rendered = 0;
const live = new Set<string>();
const turnstile = {
	render: vi.fn((el: HTMLElement, _opts: { sitekey: string }) => {
		el.innerHTML =
			'<input type="hidden" name="cf-turnstile-response" value="captcha-token">';
		const id = `widget-${++rendered}`;
		live.add(id);
		return id;
	}),
	reset: vi.fn(),
	remove: vi.fn((id: string) => {
		live.delete(id);
	}),
};
const liveWidget = () => [...live].at(-1);

const submit = (container: HTMLElement, email = "a@b.lt") => {
	fireEvent.change(screen.getByLabelText(en.auth.email), {
		target: { value: email },
	});
	fireEvent.submit(container.querySelector("form") as HTMLFormElement);
};

beforeEach(() => {
	push.mockReset();
	refresh.mockReset();
	authFetch
		.mockReset()
		.mockResolvedValue({ data: { status: true }, error: null });
	for (const f of Object.values(turnstile)) f.mockClear();
	rendered = 0;
	live.clear();
	window.turnstile = turnstile;
	magicLink
		.mockReset()
		.mockResolvedValue({ data: { status: true }, error: null });
});

afterEach(() => {
	window.turnstile = undefined;
});

describe("LoginForm", () => {
	it("leaves exactly one live Turnstile widget with the site key", () => {
		setup();
		expect(live.size).toBe(1);
		expect(turnstile.render.mock.calls.at(-1)?.[1]).toMatchObject({
			sitekey: "site-key",
		});
		const email = screen.getByLabelText(en.auth.email);
		expect(email).toHaveAttribute("type", "email");
		expect(email).toBeRequired();
	});

	it("sends the magic link with next and the captcha header", async () => {
		const { container } = setup();
		submit(container);
		await waitFor(() => expect(push).toHaveBeenCalledWith("/en/login/check"));
		expect(magicLink).toHaveBeenCalledWith(
			expect.objectContaining({
				email: "a@b.lt",
				callbackURL: "/en/account/keys",
				metadata: { lang: "en" },
			}),
			{ headers: { "x-captcha-response": "captcha-token" } },
		);
	});

	it("an off-site next falls back to the account page", async () => {
		const { container } = setup({ next: "//evil.com" });
		submit(container);
		await waitFor(() => expect(magicLink).toHaveBeenCalled());
		expect(magicLink.mock.calls[0][0].callbackURL).toBe("/en/account");
	});

	it("a failed send shows an error, stays and resets its own widget", async () => {
		magicLink.mockResolvedValue({ data: null, error: { status: 403 } });
		const { container } = setup();
		submit(container);
		expect(await screen.findByRole("alert")).toHaveTextContent(
			en.auth.errorSend,
		);
		expect(push).not.toHaveBeenCalled();
		expect(turnstile.reset).toHaveBeenCalledWith(liveWidget());
	});

	// Client-side navigation back to the form: the script is already loaded,
	// so the widget must be rendered again on the new mount.
	it("renders a fresh widget on every mount and removes it on unmount", () => {
		const first = setup();
		first.unmount();
		expect(live.size).toBe(0);
		setup();
		expect(live.size).toBe(1);
	});

	it("the demo address signs in at once, without a magic link", async () => {
		const { container } = setup();
		submit(container, " Test@Codevault ");
		await waitFor(() => expect(push).toHaveBeenCalledWith("/en/account/keys"));
		expect(refresh).toHaveBeenCalled();
		expect(authFetch).toHaveBeenCalledWith("/sign-in/demo", {
			method: "POST",
			headers: { "x-captcha-response": "captcha-token" },
		});
		expect(magicLink).not.toHaveBeenCalled();
	});

	it("a failed demo sign-in shows an error, stays and resets the widget", async () => {
		authFetch.mockResolvedValue({ data: null, error: { status: 403 } });
		const { container } = setup();
		submit(container, "test@codevault");
		expect(await screen.findByRole("alert")).toHaveTextContent(
			en.auth.errorSend,
		);
		expect(push).not.toHaveBeenCalled();
		expect(turnstile.reset).toHaveBeenCalledWith(liveWidget());
	});

	it("an address that only contains the demo one still gets a magic link", async () => {
		const { container } = setup();
		submit(container, "test@codevault.lt");
		await waitFor(() => expect(magicLink).toHaveBeenCalled());
		expect(authFetch).not.toHaveBeenCalled();
	});

	it("without OAuth keys shows no provider buttons", () => {
		setup();
		expect(
			screen.queryByRole("button", { name: /Continue with/ }),
		).not.toBeInTheDocument();
		expect(screen.queryByText(en.auth.or)).not.toBeInTheDocument();
	});

	it("an enabled provider signs in with the captcha and next", async () => {
		social.mockResolvedValue({ data: { url: "https://github.com/x" } });
		setup({ providers: ["github"] });
		expect(
			screen.queryByRole("button", { name: "Continue with Google" }),
		).not.toBeInTheDocument();
		fireEvent.click(
			screen.getByRole("button", { name: "Continue with GitHub" }),
		);
		await waitFor(() => expect(social).toHaveBeenCalled());
		expect(social).toHaveBeenCalledWith(
			{
				provider: "github",
				callbackURL: "/en/account/keys",
				errorCallbackURL: "/en/login?error=oauth",
			},
			{ headers: { "x-captcha-response": "captcha-token" } },
		);
	});

	it("a failed provider sign-in shows an error and resets the widget", async () => {
		social.mockResolvedValue({ error: { status: 400 } });
		setup({ providers: ["google"] });
		fireEvent.click(
			screen.getByRole("button", { name: "Continue with Google" }),
		);
		await waitFor(() =>
			expect(screen.getByRole("alert")).toHaveTextContent(en.auth.errorSend),
		);
		expect(turnstile.reset).toHaveBeenCalled();
	});

	it("error=oauth shows the provider message", () => {
		setup({ error: "oauth" });
		expect(screen.getByRole("alert")).toHaveTextContent(en.auth.errorOAuth);
	});

	it.each([
		["email", en.auth.errorEmail],
		["link", en.auth.errorLink],
	] as const)("error=%s shows message", (error, msg) => {
		setup({ error });
		expect(screen.getByRole("alert")).toHaveTextContent(msg);
	});

	it("register mode titles and links to login", () => {
		setup({ mode: "register" });
		expect(
			screen.getByRole("heading", { name: en.auth.registerTitle }),
		).toBeInTheDocument();
		expect(screen.getByRole("link", { name: en.auth.toLogin })).toHaveAttribute(
			"href",
			"/en/login",
		);
	});
});

describe("LoginForm accessibility", () => {
	it("has no axe violations", async () => {
		const { container } = setup();
		// jsdom computes no colours; Lighthouse checks contrast.
		await expectNoAxeViolations(container, { disable: ["color-contrast"] });
	});
});

describe("LoginForm mock account note", () => {
	it.each(["login", "register"] as const)(
		"%s shows the test@codevault note under the email field",
		(mode) => {
			setup({ mode });
			const code = screen.getByText("test@codevault", { selector: "code" });
			expect(code.parentElement).toHaveTextContent(
				"Try test@codevault: a mock account, nothing is stored.",
			);
		},
	);
});
