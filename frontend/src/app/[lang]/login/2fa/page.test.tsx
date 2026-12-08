import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import en from "@/i18n/dictionaries/en.json";

let session: { id: string } | null = null;
vi.mock("@/lib/auth/session", () => ({ getSession: async () => session }));
const push = vi.fn();
const refresh = vi.fn();
vi.mock("next/navigation", () => ({
	useRouter: () => ({ push, refresh }),
	notFound: () => {
		throw new Error("NEXT_NOT_FOUND");
	},
	redirect: (to: string) => {
		throw new Error(`REDIRECT ${to}`);
	},
}));
const verifyTotp = vi.fn();
const verifyBackupCode = vi.fn();
vi.mock("@/lib/auth/auth-client", () => ({
	authClient: { twoFactor: { verifyTotp, verifyBackupCode } },
}));

const { default: TwoFactorPage } = await import("./page");
const page = async (search: Record<string, string> = {}, lang = "en") =>
	render(
		await TwoFactorPage({
			params: Promise.resolve({ lang }),
			searchParams: Promise.resolve(search),
		} as never),
	);
const enter = (code: string) => {
	fireEvent.change(screen.getByLabelText(en.auth.twoFactorCode), {
		target: { value: code },
	});
	fireEvent.click(
		screen.getByRole("button", { name: en.auth.twoFactorVerify }),
	);
};

beforeEach(() => {
	vi.clearAllMocks();
	session = null;
});

describe("two-factor sign-in page", () => {
	it("a valid app code goes on to next", async () => {
		verifyTotp.mockResolvedValue({ data: { token: "t" } });
		await page({ next: "/en/account/keys" });
		enter("123 456");
		await waitFor(() => expect(push).toHaveBeenCalledWith("/en/account/keys"));
		expect(verifyTotp).toHaveBeenCalledWith({ code: "123456" });
		expect(refresh).toHaveBeenCalled();
	});

	it("a wrong code shows an error and stays", async () => {
		verifyTotp.mockResolvedValue({ error: { status: 401 } });
		await page();
		enter("000000");
		await waitFor(() =>
			expect(screen.getByRole("alert")).toHaveTextContent(
				en.auth.twoFactorError,
			),
		);
		expect(push).not.toHaveBeenCalled();
	});

	it("can switch to a backup code", async () => {
		verifyBackupCode.mockResolvedValue({ data: { token: "t" } });
		await page();
		fireEvent.click(
			screen.getByRole("button", { name: en.auth.twoFactorUseBackup }),
		);
		enter("abcde-12345");
		await waitFor(() =>
			expect(verifyBackupCode).toHaveBeenCalledWith({ code: "abcde-12345" }),
		);
		expect(verifyTotp).not.toHaveBeenCalled();
		expect(push).toHaveBeenCalledWith("/en/account");
	});

	it.each(["//evil.com", "https://evil.com", "/en/\\evil.com"])(
		"next=%s falls back to the account page",
		async (next) => {
			verifyTotp.mockResolvedValue({ data: { token: "t" } });
			await page({ next });
			enter("123456");
			await waitFor(() => expect(push).toHaveBeenCalledWith("/en/account"));
		},
	);

	it("signed in already: goes to next", async () => {
		session = { id: "u1" };
		await expect(page({ next: "/en/cart" })).rejects.toThrow(
			"REDIRECT /en/cart",
		);
	});

	it("unknown locale: not found", async () => {
		await expect(page({}, "xx")).rejects.toThrow("NEXT_NOT_FOUND");
	});
});
