export type Platform = "steam" | "psn" | "xbox" | "nintendo" | "steamGift";

export type MockProduct = {
	id: string;
	platform: Platform;
	compatible: boolean;
	discount: number;
};

const platforms: Platform[] = ["steam", "psn", "xbox", "nintendo", "steamGift"];

// Placeholder catalogue until a backend exists. Every third item is
// region-incompatible so the red state is visible.
export function mockProducts(count: number, seed: number): MockProduct[] {
	return Array.from({ length: count }, (_, i) => ({
		id: `p-${seed}-${i}`,
		platform: platforms[(i + seed) % platforms.length],
		compatible: i % 3 !== 2,
		discount: 10 + ((i * 7 + seed * 13) % 80),
	}));
}
