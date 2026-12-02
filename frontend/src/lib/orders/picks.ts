/** The parts of a past order that co-purchase ranking needs. */
export type PastOrder = { status: string; lines: { slug: string }[] };

// Products most often bought together with any cart product.
// TODO(checkout): same query in SQL over the orders table.
export function boughtTogether(
	cartSlugs: string[],
	orders: PastOrder[],
	limit = 3,
): string[] {
	const cart = new Set(cartSlugs);
	const counts = new Map<string, number>();
	for (const order of orders) {
		if (order.status !== "fulfilled") continue;
		const slugs = new Set(order.lines.map((l) => l.slug));
		if (![...slugs].some((s) => cart.has(s))) continue;
		for (const s of slugs) {
			if (!cart.has(s)) counts.set(s, (counts.get(s) ?? 0) + 1);
		}
	}
	return [...counts]
		.sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
		.slice(0, limit)
		.map(([s]) => s);
}
