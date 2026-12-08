import {
	allTransactions,
	CSV_HEADER,
	csvRow,
	isTxKind,
	txCsvRow,
} from "@/lib/account/wallet";
import { getSession } from "@/lib/auth/session";

// Streams the signed-in user's ledger as CSV, one backend page at a time.
export async function GET(request: Request) {
	if (!(await getSession())) return new Response(null, { status: 401 });
	const raw = new URL(request.url).searchParams.get("kind");
	const kind = isTxKind(raw) ? raw : undefined;
	const encoder = new TextEncoder();
	const rows = allTransactions(kind);
	const body = new ReadableStream<Uint8Array>({
		start(controller) {
			controller.enqueue(encoder.encode(csvRow(CSV_HEADER)));
		},
		async pull(controller) {
			try {
				const { value, done } = await rows.next();
				if (done) controller.close();
				else controller.enqueue(encoder.encode(txCsvRow(value)));
			} catch (err) {
				console.error(
					"[wallet] export failed:",
					err instanceof Error ? err.message : "unknown error",
				);
				controller.error(err);
			}
		},
	});
	return new Response(body, {
		headers: {
			"content-type": "text/csv; charset=utf-8",
			"content-disposition":
				'attachment; filename="codevault-transactions.csv"',
			"cache-control": "no-store",
		},
	});
}
