"use server";

import { randomNumberClient } from "@/lib/grpc/client";

export type RandomNumberResult =
	| { ok: true; value: number }
	| { ok: false; error: string };

const RANGE = { min: 1, max: 100 };
const CALL_OPTIONS = { timeoutMs: 3000 };
const UNAVAILABLE = "Couldn't reach the number service. Try again.";

export async function getRandomNumber(): Promise<RandomNumberResult> {
	try {
		const { value } = await randomNumberClient().getRandomNumber(
			RANGE,
			CALL_OPTIONS,
		);
		return { ok: true, value };
	} catch (error) {
		console.error("getRandomNumber failed", error);
		return { ok: false, error: UNAVAILABLE };
	}
}
