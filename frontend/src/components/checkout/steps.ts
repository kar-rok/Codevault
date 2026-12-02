export type CheckoutStep = 1 | 2 | 3;

// Which checkout step a path is on; null outside /{lang}/checkout.
export function checkoutStep(path: string, lang: string): CheckoutStep | null {
	const rest = path.split("?")[0];
	const base = `/${lang}/checkout`;
	if (rest !== base && !rest.startsWith(`${base}/`)) return null;
	if (rest.startsWith(`${base}/complete`)) return 3;
	if (rest === base || rest === `${base}/`) return 1;
	return 2;
}
