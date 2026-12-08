import "server-only";
import { timestampDate } from "@bufbuild/protobuf/wkt";
import { Code, ConnectError } from "@connectrpc/connect";
import {
	type Transaction,
	TransactionKind,
} from "@/gen/codevault/wallet/v1/wallet_service_pb";
import { walletClient } from "@/lib/grpc/client";
import { hasControlChars } from "./text";

export const TX_KINDS = [
	"top_up",
	"purchase",
	"refund",
	"cashback",
	"redeem",
] as const;
export type TxKind = (typeof TX_KINDS)[number];

const TO_PROTO: Record<TxKind, TransactionKind> = {
	top_up: TransactionKind.TOP_UP,
	purchase: TransactionKind.PURCHASE,
	refund: TransactionKind.REFUND,
	cashback: TransactionKind.CASHBACK,
	redeem: TransactionKind.REDEEM,
};
const FROM_PROTO = new Map(
	Object.entries(TO_PROTO).map(([k, v]) => [v, k as TxKind]),
);

export const isTxKind = (v: unknown): v is TxKind =>
	TX_KINDS.includes(v as TxKind);

export type TxView = {
	id: string;
	kind: TxKind;
	amountCents: number;
	orderId: string;
	/** ISO time. */
	createdAt: string;
};

export type Balance = { balanceCents: number; cashbackCents: number };

// Same alphabet the backend accepts; anything else is a forged link.
const CURSOR = /^[A-Za-z0-9_-]{1,128}$/;

function toView(t: Transaction): TxView {
	return {
		id: t.id,
		kind: FROM_PROTO.get(t.kind) ?? "purchase",
		amountCents: Number(t.amountCents),
		orderId: t.orderId,
		createdAt: t.createdAt ? timestampDate(t.createdAt).toISOString() : "",
	};
}

export async function getBalance(): Promise<Balance> {
	const res = await walletClient().getBalance({});
	return {
		balanceCents: Number(res.balanceCents),
		cashbackCents: Number(res.cashbackCents),
	};
}

export async function listTransactions(
	kind?: TxKind,
	cursor?: string,
): Promise<{ rows: TxView[]; nextCursor: string }> {
	const res = await walletClient().listTransactions({
		kind: kind ? TO_PROTO[kind] : TransactionKind.UNSPECIFIED,
		cursor: cursor && CURSOR.test(cursor) ? cursor : "",
	});
	return { rows: res.transactions.map(toView), nextCursor: res.nextCursor };
}

/** Every row, page by page, up to `maxPages` pages. */
export async function* allTransactions(kind?: TxKind, maxPages = 250) {
	let cursor = "";
	for (let page = 0; page < maxPages; page++) {
		const { rows, nextCursor } = await listTransactions(kind, cursor);
		yield* rows;
		if (!nextCursor) return;
		cursor = nextCursor;
	}
}

export type RedeemResult =
	| { ok: true; creditedCents: number; balanceCents: number }
	| { ok: false; error: "invalid" | "limited" | "failed" };

export async function redeem(code: string): Promise<RedeemResult> {
	const trimmed = code.trim();
	if (!trimmed || trimmed.length > 64 || hasControlChars(trimmed))
		return { ok: false, error: "invalid" };
	try {
		const res = await walletClient().redeem({ code: trimmed });
		return {
			ok: true,
			creditedCents: Number(res.creditedCents),
			balanceCents: Number(res.balanceCents),
		};
	} catch (err) {
		const code = ConnectError.from(err).code;
		if (code === Code.InvalidArgument) return { ok: false, error: "invalid" };
		if (code === Code.ResourceExhausted) return { ok: false, error: "limited" };
		console.error("[wallet] redeem failed:", ConnectError.from(err).code);
		return { ok: false, error: "failed" };
	}
}

// Spreadsheet apps run cells starting with these as formulas.
const FORMULA = /^[=+\-@\t\r]/;

export function csvCell(value: string): string {
	const safe = FORMULA.test(value) ? `'${value}` : value;
	return /[",\n\r]/.test(safe) ? `"${safe.replaceAll('"', '""')}"` : safe;
}

export function csvRow(cells: string[]): string {
	return `${cells.map(csvCell).join(",")}\r\n`;
}

export const CSV_HEADER = ["date", "kind", "amount", "order"];

// The amount is our own number, so it skips the formula guard: a refund
// stays -5.00 rather than '-5.00.
export function txCsvRow(t: TxView): string {
	const amount = (t.amountCents / 100).toFixed(2);
	return `${[csvCell(t.createdAt), csvCell(t.kind), amount, csvCell(t.orderId)].join(",")}\r\n`;
}
