// Mock account data. TODO(checkout): replace with real orders and keys.

export type MockOrder = {
	id: string;
	date: string;
	status: "fulfilled" | "incomplete";
	title: string;
	payment: string;
	total: string;
};

export type MockKey = {
	orderId: string;
	date: string;
	product: string;
	seller: string;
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
		orderId: "o-8f3k2d",
		date: "2026-11-28",
		product: "Elden Ring (PC) Steam Key GLOBAL",
		seller: "KeyForge",
		price: "€29.99",
	},
	{
		orderId: "o-7a1m9q",
		date: "2026-11-16",
		product: "Minecraft Java & Bedrock (PC) GLOBAL",
		seller: "PixelMart",
		price: "€19.49",
	},
	{
		orderId: "o-5b8n1r",
		date: "2026-09-23",
		product: "Steam Gift Card 10 EUR",
		seller: "GiftHub",
		price: "€10.83",
	},
];
