import { act, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { PhoneDetect, usePhoneDevice } from "./PhoneDetect";

function stubScreen(width: number, height: number, coarse = true) {
	vi.stubGlobal("matchMedia", (q: string) => ({
		matches: coarse && q === "(hover: none) and (pointer: coarse)",
	}));
	vi.stubGlobal("screen", { width, height });
}

afterEach(() => {
	vi.unstubAllGlobals();
	delete document.documentElement.dataset.device;
});

describe("PhoneDetect", () => {
	it("marks a touch phone screen", () => {
		stubScreen(412, 915);
		render(<PhoneDetect />);
		expect(document.documentElement.dataset.device).toBe("phone");
	});

	it("landscape phone stays phone", () => {
		stubScreen(915, 412);
		render(<PhoneDetect />);
		expect(document.documentElement.dataset.device).toBe("phone");
	});

	it("leaves a tablet alone", () => {
		stubScreen(1024, 1366);
		render(<PhoneDetect />);
		expect(document.documentElement.dataset.device).toBeUndefined();
	});
});

function Device({ server }: { server: boolean }) {
	return <span data-testid="device">{String(usePhoneDevice(server))}</span>;
}

describe("usePhoneDevice", () => {
	it("follows the attribute once the browser check sets it", async () => {
		render(<Device server={false} />);
		expect(screen.getByTestId("device")).toHaveTextContent("false");
		await act(async () => {
			document.documentElement.dataset.device = "phone";
		});
		expect(screen.getByTestId("device")).toHaveTextContent("true");
	});
});
