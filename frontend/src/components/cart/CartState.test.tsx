import { act, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { CartResult } from "@/app/actions/cart";
import en from "@/i18n/dictionaries/en.json";
import { MAX_QTY } from "@/lib/cart/line";
import type { PricedCart } from "@/lib/cart/price";
import { pricedCart, pricedLine } from "../../../test/cart-fixtures";
import { AddToCartButton } from "./AddToCartButton";
import { CartLineRow } from "./CartLineRow";
import { CartStateProvider } from "./CartState";
import { MiniCart } from "./MiniCart";

// Each action call waits until the test settles it.
type Call = { args: unknown[]; settle: (r: CartResult) => void };
const { calls, deferred } = vi.hoisted(() => {
	const calls: Call[] = [];
	const deferred = (...args: unknown[]) =>
		new Promise<CartResult>((settle) => calls.push({ args, settle }));
	return { calls, deferred };
});
vi.mock("@/app/actions/cart", () => ({
	addToCart: deferred,
	updateQty: deferred,
	removeFromCart: deferred,
}));

const ok = (cart: PricedCart): CartResult => ({
	ok: true,
	count: cart.count,
	cart,
});
const badge = () =>
	within(screen.getByRole("button", { name: en.cart.open })).queryByText(
		/^\d+$/,
	);

const rowQty = () =>
	within(screen.getAllByRole("listitem")[0]).getByText(/^\d+$/);

// React holds optimistic state until every pending action has settled, so
// none may outlive its test.
afterEach(async () => {
	await act(async () => {
		for (const c of calls) c.settle({ ok: false, error: "failed" });
	});
});

beforeEach(() => {
	calls.length = 0;
	document.documentElement.lang = "en";
});

function shop(initial: PricedCart) {
	return render(
		<CartStateProvider initial={initial} errorText={en.cart.error}>
			<MiniCart cart={initial} lang="en" labels={en.cart} />
			<AddToCartButton slug="elden-ring" vendor="PixelVault" mode="buy">
				Add
			</AddToCartButton>
			<ul>
				{initial.lines.map((line) => (
					<CartLineRow key={line.slug} line={line} lang="en" dict={en} />
				))}
			</ul>
		</CartStateProvider>,
	);
}

describe("optimistic cart", () => {
	it("the badge shows +1 before the action resolves", async () => {
		const start = pricedCart([pricedLine({ qty: 1 })]);
		shop(start);
		expect(badge()).toHaveTextContent("1");
		await userEvent.click(screen.getByRole("button", { name: "Add" }));
		expect(calls).toHaveLength(1);
		expect(badge()).toHaveTextContent("2");
		const after = pricedCart([pricedLine({ qty: 2, lineCents: 2000 })]);
		await act(async () => calls[0].settle(ok(after)));
		expect(badge()).toHaveTextContent("2");
	});

	it("rolls back a rejected add", async () => {
		const start = pricedCart([pricedLine({ qty: 1 })]);
		shop(start);
		await userEvent.click(screen.getByRole("button", { name: "Add" }));
		expect(badge()).toHaveTextContent("2");
		await act(async () => calls[0].settle({ ok: false, error: "unavailable" }));
		expect(badge()).toHaveTextContent("1");
		expect(screen.getByRole("alert")).toHaveTextContent(en.cart.error);
	});

	it("five fast increments land on qty+5 capped", async () => {
		const start = pricedCart([pricedLine({ qty: 3 })]);
		shop(start);
		const plus = screen.getByRole("button", { name: en.checkout.increase });
		for (let i = 0; i < 5; i++) await userEvent.click(plus);
		expect(rowQty()).toHaveTextContent("8");
		expect(calls.map((c) => c.args[2])).toEqual([4, 5, 6, 7, 8]);
		await act(async () => {
			for (const [i, c] of calls.entries())
				c.settle(ok(pricedCart([pricedLine({ qty: 4 + i })])));
		});
		expect(rowQty()).toHaveTextContent("8");
		expect(badge()).toHaveTextContent("8");
	});

	it("stops at the maximum quantity", async () => {
		shop(pricedCart([pricedLine({ qty: MAX_QTY - 2 })]));
		const plus = screen.getByRole("button", { name: en.checkout.increase });
		for (let i = 0; i < 5; i++) await userEvent.click(plus);
		expect(rowQty()).toHaveTextContent(String(MAX_QTY));
		expect(plus).toBeDisabled();
		expect(calls.map((c) => c.args[2])).toEqual([MAX_QTY - 1, MAX_QTY]);
	});

	it("rolls back a failed quantity change", async () => {
		shop(pricedCart([pricedLine({ qty: 3 })]));
		await userEvent.click(
			screen.getByRole("button", { name: en.checkout.increase }),
		);
		expect(rowQty()).toHaveTextContent("4");
		await act(async () => calls[0].settle({ ok: false, error: "failed" }));
		expect(rowQty()).toHaveTextContent("3");
		expect(screen.getByRole("alert")).toHaveTextContent(en.cart.error);
	});

	it("remove hides the row immediately", async () => {
		shop(
			pricedCart([
				pricedLine({ qty: 2 }),
				pricedLine({ slug: "hades", name: "Hades" }),
			]),
		);
		const removes = screen.getAllByRole("button", {
			name: en.checkout.remove,
		});
		await userEvent.click(removes[0]);
		expect(screen.queryByRole("link", { name: "Elden Ring" })).toBeNull();
		expect(screen.getByRole("link", { name: "Hades" })).toBeInTheDocument();
		expect(badge()).toHaveTextContent("1");
	});
});
