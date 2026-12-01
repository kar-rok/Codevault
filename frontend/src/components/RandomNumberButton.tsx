"use client";

import { useState, useTransition } from "react";
import {
	getRandomNumber,
	type RandomNumberResult,
} from "@/app/actions/random-number";
import { Button } from "@/components/ui/Button";

export function RandomNumberButton() {
	const [result, setResult] = useState<RandomNumberResult | null>(null);
	const [isPending, startTransition] = useTransition();

	const roll = () =>
		startTransition(async () => {
			const next = await getRandomNumber();
			startTransition(() => setResult(next));
		});

	return (
		<div className="flex flex-col items-center gap-3">
			<Button onClick={roll} disabled={isPending}>
				{isPending ? "Rolling…" : "Get random number"}
			</Button>
			<RandomNumberResultView result={result} />
		</div>
	);
}

function RandomNumberResultView({
	result,
}: {
	result: RandomNumberResult | null;
}) {
	if (!result) return null;
	if (!result.ok) {
		return (
			<p role="alert" className="text-sm text-foreground">
				{result.error}
			</p>
		);
	}
	return (
		<output aria-live="polite" className="text-4xl font-semibold text-primary">
			{result.value}
		</output>
	);
}
