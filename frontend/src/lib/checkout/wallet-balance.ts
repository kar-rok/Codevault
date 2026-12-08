import "server-only";
import { getBalance } from "@/lib/account/wallet";

// The signed-in user's wallet balance in cents, or null when unknown (the
// wallet method is then disabled rather than failing the payment page).
export async function walletBalanceCents(): Promise<number | null> {
	try {
		return (await getBalance()).balanceCents;
	} catch {
		return null;
	}
}
