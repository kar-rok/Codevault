"use client";

import {
	createContext,
	type ReactNode,
	startTransition,
	use,
	useEffect,
	useOptimistic,
	useRef,
	useState,
} from "react";
import {
	addToCart,
	type CartResult,
	removeFromCart,
	updateQty,
} from "@/app/actions/cart";
import { applyCartChange, type CartChange } from "@/lib/cart/optimistic";
import type { PricedCart, PricedLine } from "@/lib/cart/price";

type AddOptions = {
	mode: "modal" | "buy";
	lang: string;
	/** On cart pages, whose server-rendered parts depend on the cart. */
	refreshPage: boolean;
};

type CartState = {
	/** The cart with every unconfirmed change applied. */
	cart: PricedCart;
	/** Resolves true once the server took it, false when it refused. */
	add: (
		slug: string,
		vendor: string | null,
		opts: AddOptions,
	) => Promise<boolean>;
	setQty: (slug: string, vendor: string, qty: number) => void;
	remove: (slug: string, vendor: string) => void;
};

const CartContext = createContext<CartState | null>(null);

// How long a failed change's message stays up.
const ERROR_MS = 5_000;

// The visitor's cart for the header, the cart pages and every add button.
// Each change shows at once (useOptimistic) while its action runs in a
// transition; the action's cart then becomes the confirmed one, or, when it
// fails, the change rolls back and an error shows. `initial` is the
// layout's cart; a newer one from the server (refresh, sign-in) wins.
export function CartStateProvider({
	initial,
	errorText,
	children,
}: {
	initial: PricedCart;
	errorText: string;
	children: ReactNode;
}) {
	const [taken, setTaken] = useState({ from: initial, cart: initial });
	const confirmed = taken.from === initial ? taken.cart : initial;
	const [cart, applyChange] = useOptimistic(confirmed, applyCartChange);
	const [error, setError] = useState(false);
	const latestInitial = useRef(initial);
	latestInitial.current = initial;

	useEffect(() => {
		if (!error) return;
		const timer = setTimeout(() => setError(false), ERROR_MS);
		return () => clearTimeout(timer);
	}, [error]);

	function run(change: CartChange, action: () => Promise<CartResult>) {
		return new Promise<boolean>((resolve) => {
			startTransition(async () => {
				applyChange(change);
				const result = await action().catch(
					(): CartResult => ({ ok: false, error: "failed" }),
				);
				startTransition(() => {
					// No result: the action redirected (buy now).
					if (result?.ok) {
						setTaken({ from: latestInitial.current, cart: result.cart });
					}
					setError(result ? !result.ok : false);
				});
				resolve(result ? result.ok : true);
			});
		});
	}

	const value: CartState = {
		cart,
		add: (slug, vendor, { mode, lang, refreshPage }) =>
			run({ kind: "add", slug, vendor }, () =>
				addToCart(slug, vendor, mode, lang, refreshPage),
			),
		setQty: (slug, vendor, qty) => {
			run({ kind: "qty", slug, vendor, qty }, () =>
				updateQty(slug, vendor, qty),
			);
		},
		remove: (slug, vendor) => {
			run({ kind: "remove", slug, vendor }, () => removeFromCart(slug, vendor));
		},
	};

	return (
		<CartContext value={value}>
			{children}
			<p
				role="alert"
				className={
					error
						? "fixed bottom-4 left-1/2 z-50 w-max max-w-[calc(100vw-2rem)] -translate-x-1/2 rounded-control bg-nav px-4 py-3 text-sm font-bold text-danger shadow-lg shadow-shadow"
						: "sr-only"
				}
			>
				{error ? errorText : ""}
			</p>
		</CartContext>
	);
}

export function useCartState(): CartState | null {
	return use(CartContext);
}

// The cart to show: the live one inside a provider, else the server's.
export function useCartView(server: PricedCart): PricedCart {
	return useCartState()?.cart ?? server;
}

const same = (a: PricedLine, b: PricedLine) =>
	a.slug === b.slug && a.vendor === b.vendor;

// A server-rendered cart line as it stands now: null once removed. The page
// and the provider price the same request's cart, so they hold the same lines.
export function useCartLine(line: PricedLine): PricedLine | null {
	const state = useCartState();
	if (!state) return line;
	return state.cart.lines.find((l) => same(l, line)) ?? null;
}
