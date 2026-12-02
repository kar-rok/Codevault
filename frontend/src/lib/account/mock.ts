// Mock account data. TODO(checkout): replace with real orders and keys.

export type MockOrder = {
	id: string;
	date: string;
	status: "fulfilled" | "incomplete" | "declined";
	/** Set when keys of the order were returned. */
	refundedCents?: number;
	title: string;
	payment: string;
	total: string;
};

export type MockKey = {
	/** Same shape as backend key ids so the key page serves both. */
	id: string;
	code: string;
	unitCents: number;
	orderId: string;
	date: string;
	product: string;
	vendor: string;
	price: string;
};

export const mockOrders: MockOrder[] = [
	{
		id: "o-8f3k2d",
		date: "2026-11-28 18:42",
		status: "fulfilled",
		title: "Elden Ring (PC) Steam Key GLOBAL",
		payment: "Google Pay",
		total: "€29.99",
	},
	{
		id: "o-7a1m9q",
		date: "2026-11-16 00:08",
		status: "fulfilled",
		title: "Minecraft Java & Bedrock (PC) GLOBAL",
		payment: "Credit or debit card",
		total: "€19.49",
	},
	{
		id: "o-6c2x4z",
		date: "2026-10-03 13:52",
		status: "incomplete",
		title: "Spotify Premium 3 Months",
		payment: "Credit or debit card",
		total: "€24.96",
	},
	{
		id: "o-5b8n1r",
		date: "2026-09-23 21:50",
		status: "fulfilled",
		title: "Steam Gift Card 10 EUR",
		payment: "Instant bank payment",
		total: "€10.83",
	},
];

export const mockKeys: MockKey[] = [
	{
		id: "k-mockeldenpc1",
		code: "EL7DR-RNG24-PCKEY",
		unitCents: 2999,
		orderId: "o-8f3k2d",
		date: "2026-11-28",
		product: "Elden Ring (PC) Steam Key GLOBAL",
		vendor: "KeyForge",
		price: "€29.99",
	},
	{
		id: "k-mockminecrft",
		code: "MC4JV-BDRK9-PCKEY",
		unitCents: 1949,
		orderId: "o-7a1m9q",
		date: "2026-11-16",
		product: "Minecraft Java & Bedrock (PC) GLOBAL",
		vendor: "PixelMart",
		price: "€19.49",
	},
	{
		id: "k-mocksteamgc1",
		code: "STM10-GFTCD-EUR83",
		unitCents: 1083,
		orderId: "o-5b8n1r",
		date: "2026-09-23",
		product: "Steam Gift Card 10 EUR",
		vendor: "GiftHub",
		price: "€10.83",
	},
];

// A signed-in user's past mock purchase as a fulfilled order with revealed
// keys, so "View key" replays the same post-checkout page as real orders.
export function mockOrderView(orderId: string) {
	const keys = mockKeys.filter((k) => k.orderId === orderId);
	if (keys.length === 0) return null;
	return {
		id: orderId,
		keys: keys.map((k) => ({
			id: k.id,
			productName: k.product,
			vendor: k.vendor,
			unitCents: k.unitCents,
			state: "revealed" as const,
			code: k.code,
		})),
	};
}
