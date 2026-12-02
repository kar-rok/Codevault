"use client";

import { CircleAlert, X } from "lucide-react";
import { useState } from "react";

type PaymentErrorProps = { title: string; text: string; dismiss: string };

// Dismissible decline box shown after a failed payment.
export function PaymentError({ title, text, dismiss }: PaymentErrorProps) {
	const [open, setOpen] = useState(true);
	if (!open) return null;
	return (
		<div
			role="alert"
			className="flex gap-3 rounded border border-danger bg-danger/10 p-4"
		>
			<CircleAlert aria-hidden="true" className="size-5 shrink-0 text-danger" />
			<div className="flex flex-1 flex-col gap-1">
				<p className="font-bold">{title}</p>
				<p className="text-sm text-muted-2">{text}</p>
			</div>
			<button
				type="button"
				onClick={() => setOpen(false)}
				aria-label={dismiss}
				className="self-start"
			>
				<X aria-hidden="true" className="size-4" />
			</button>
		</div>
	);
}
