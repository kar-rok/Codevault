import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import en from "@/i18n/dictionaries/en.json";

const refresh = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh }) }));
const twoFactor = vi.hoisted(() => ({
	enable: vi.fn(),
	disable: vi.fn(),
	verifyTotp: vi.fn(),
}));
vi.mock("@/lib/auth/auth-client", () => ({ authClient: { twoFactor } }));

const { TwoFactorSettings } = await import("./TwoFactorSettings");
const t = en.account;
const URI =
	"otpauth://totp/Codevault:a%40b.lt?secret=JBSWY3DPEHPK3PXP&issuer=Codevault";
const CODES = ["aaaaa-11111", "bbbbb-22222"];

beforeEach(() => {
	vi.clearAllMocks();
	twoFactor.enable.mockResolvedValue({
		data: { totpURI: URI, backupCodes: CODES },
		error: null,
	});
	twoFactor.verifyTotp.mockResolvedValue({ data: { token: "t" }, error: null });
	twoFactor.disable.mockResolvedValue({ data: { status: true }, error: null });
});

const startSetup = async () => {
	render(<TwoFactorSettings enabled={false} labels={t} />);
	fireEvent.click(screen.getByRole("button", { name: t.mfaTurnOn }));
	await screen.findByRole("img", { name: t.mfaTitle });
};
const enterCode = (code: string) => {
	fireEvent.change(screen.getByLabelText(t.mfaCode), {
		target: { value: code },
	});
	fireEvent.click(screen.getByRole("button", { name: t.mfaConfirm }));
};

describe("TwoFactorSettings", () => {
	it("turning on shows a QR code and the setup key, not the backup codes", async () => {
		await startSetup();
		expect(twoFactor.enable).toHaveBeenCalledWith({});
		expect(screen.getByText("JBSWY3DPEHPK3PXP")).toBeInTheDocument();
		expect(screen.queryByText(CODES[0])).not.toBeInTheDocument();
	});

	it("a confirmed code shows the backup codes once", async () => {
		await startSetup();
		enterCode("123 456");
		await screen.findByText(CODES[0]);
		expect(twoFactor.verifyTotp).toHaveBeenCalledWith({ code: "123456" });
		expect(screen.getByText(CODES[1])).toBeInTheDocument();
		fireEvent.click(screen.getByRole("button", { name: t.mfaDone }));
		expect(refresh).toHaveBeenCalled();
		expect(screen.queryByText(CODES[0])).not.toBeInTheDocument();
	});

	it("a wrong code shows an error and keeps the QR code", async () => {
		twoFactor.verifyTotp.mockResolvedValue({
			data: null,
			error: { status: 401 },
		});
		await startSetup();
		enterCode("000000");
		await waitFor(() =>
			expect(screen.getByRole("alert")).toHaveTextContent(t.mfaError),
		);
		expect(screen.getByRole("img", { name: t.mfaTitle })).toBeInTheDocument();
	});

	it("when on, offers turning it off", async () => {
		render(<TwoFactorSettings enabled labels={t} />);
		expect(screen.getByText(t.mfaOn)).toBeInTheDocument();
		fireEvent.click(screen.getByRole("button", { name: t.mfaTurnOff }));
		await waitFor(() => expect(refresh).toHaveBeenCalled());
		expect(twoFactor.disable).toHaveBeenCalledWith({});
	});
});
