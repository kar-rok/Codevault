import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import en from "@/i18n/dictionaries/en.json";
import ErrorPage from "./error";

describe("error page", () => {
	it("shows the message and retries", () => {
		const retry = vi.fn();
		render(<ErrorPage retry={retry} />);
		expect(
			screen.getByRole("heading", { name: en.error.title }),
		).toBeInTheDocument();
		expect(screen.getByRole("link", { name: en.error.home })).toHaveAttribute(
			"href",
			"/en",
		);
		fireEvent.click(screen.getByRole("button", { name: en.error.retry }));
		expect(retry).toHaveBeenCalledOnce();
	});
});
