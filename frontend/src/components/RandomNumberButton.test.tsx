import { fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
	getRandomNumber,
	type RandomNumberResult,
} from "@/app/actions/random-number";
import { RandomNumberButton } from "./RandomNumberButton";

vi.mock("@/app/actions/random-number", () => ({ getRandomNumber: vi.fn() }));

const action = vi.mocked(getRandomNumber);

describe("RandomNumberButton", () => {
	beforeEach(() => action.mockReset());

	it("shows value after click", async () => {
		action.mockResolvedValue({ ok: true, value: 7 });
		render(<RandomNumberButton />);
		await userEvent.click(
			screen.getByRole("button", { name: "Get random number" }),
		);
		expect(await screen.findByText("7")).toBeInTheDocument();
	});

	it("shows error on failure", async () => {
		action.mockResolvedValue({ ok: false, error: "boom" });
		render(<RandomNumberButton />);
		await userEvent.click(
			screen.getByRole("button", { name: "Get random number" }),
		);
		expect(await screen.findByRole("alert")).toHaveTextContent("boom");
	});

	it("disables button while pending", async () => {
		let resolve: (value: RandomNumberResult) => void = () => {};
		action.mockReturnValue(
			new Promise((r) => {
				resolve = r;
			}),
		);
		render(<RandomNumberButton />);
		fireEvent.click(screen.getByRole("button", { name: "Get random number" }));
		const pending = await screen.findByRole("button", { name: "Rolling…" });
		expect(pending).toBeDisabled();
		fireEvent.click(pending);
		expect(action).toHaveBeenCalledTimes(1);
		resolve({ ok: true, value: 3 });
		expect(await screen.findByText("3")).toBeInTheDocument();
	});
});
