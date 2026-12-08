// @vitest-environment node
import { timestampFromDate } from "@bufbuild/protobuf/wkt";
import { Code, ConnectError } from "@connectrpc/connect";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { TransactionKind } from "@/gen/codevault/wallet/v1/wallet_service_pb";

const client = vi.hoisted(() => ({
	getBalance: vi.fn(),
	listTransactions: vi.fn(),
	redeem: vi.fn(),
}));
vi.mock("@/lib/grpc/client", () => ({ walletClient: () => client }));

const {
	allTransactions,
	csvCell,
	getBalance,
	listTransactions,
	redeem,
	txCsvRow,
} = await import("./wallet");

const tx = (
	id: string,
	kind: TransactionKind,
	cents: number,
	orderId = "",
) => ({
	id,
	kind,
	amountCents: BigInt(cents),
	orderId,
	createdAt: timestampFromDate(new Date("2026-12-07T10:00:00Z")),
});

beforeEach(() => vi.clearAllMocks());

describe("wallet wrappers", () => {
	it("reads the balance as numbers", async () => {
		client.getBalance.mockResolvedValue({
			balanceCents: BigInt(2000),
			cashbackCents: BigInt(40),
		});
		expect(await getBalance()).toEqual({
			balanceCents: 2000,
			cashbackCents: 40,
		});
	});

	it("filters by kind and drops a forged cursor", async () => {
		client.listTransactions.mockResolvedValue({
			transactions: [tx("wtx-1", TransactionKind.CASHBACK, 40, "o-1")],
			nextCursor: "abc",
		});
		const page = await listTransactions("cashback", "bad cursor'--");
		expect(client.listTransactions).toHaveBeenCalledWith({
			kind: TransactionKind.CASHBACK,
			cursor: "",
		});
		expect(page).toEqual({
			rows: [
				{
					id: "wtx-1",
					kind: "cashback",
					amountCents: 40,
					orderId: "o-1",
					createdAt: "2026-12-07T10:00:00.000Z",
				},
			],
			nextCursor: "abc",
		});
		await listTransactions(undefined, "Zm9v_-1");
		expect(client.listTransactions).toHaveBeenLastCalledWith({
			kind: TransactionKind.UNSPECIFIED,
			cursor: "Zm9v_-1",
		});
	});

	it("walks every page", async () => {
		client.listTransactions
			.mockResolvedValueOnce({
				transactions: [tx("a", TransactionKind.REDEEM, 500)],
				nextCursor: "c1",
			})
			.mockResolvedValueOnce({
				transactions: [tx("b", TransactionKind.PURCHASE, -300)],
				nextCursor: "",
			});
		const ids = [];
		for await (const t of allTransactions()) ids.push(t.id);
		expect(ids).toEqual(["a", "b"]);
		expect(client.listTransactions).toHaveBeenLastCalledWith({
			kind: TransactionKind.UNSPECIFIED,
			cursor: "c1",
		});
	});

	it.each([
		[Code.InvalidArgument, "invalid"],
		[Code.ResourceExhausted, "limited"],
		[Code.Unavailable, "failed"],
	] as const)("redeem maps %s to %s", async (code, error) => {
		vi.spyOn(console, "error").mockImplementation(() => {});
		client.redeem.mockRejectedValue(new ConnectError("x", code));
		expect(await redeem("CODEVAULT-5")).toEqual({ ok: false, error });
	});

	it("redeem trims and reports the credit", async () => {
		client.redeem.mockResolvedValue({
			creditedCents: BigInt(500),
			balanceCents: BigInt(2500),
		});
		expect(await redeem("  codevault-5 ")).toEqual({
			ok: true,
			creditedCents: 500,
			balanceCents: 2500,
		});
		expect(client.redeem).toHaveBeenCalledWith({ code: "codevault-5" });
	});

	it.each(["", "   ", "a".repeat(65), "x\u0000y"])(
		"redeem refuses %j without a call",
		async (code) => {
			expect(await redeem(code)).toEqual({ ok: false, error: "invalid" });
			expect(client.redeem).not.toHaveBeenCalled();
		},
	);
});

describe("csv", () => {
	it.each([
		['=HYPERLINK("x")', '"\'=HYPERLINK(""x"")"'],
		["+1", "'+1"],
		["-1", "'-1"],
		["@SUM(A1)", "'@SUM(A1)"],
		["a,b", '"a,b"'],
		["plain", "plain"],
	])("%s becomes %s", (input, want) => {
		expect(csvCell(input)).toBe(want);
	});

	it("keeps amounts numeric", () => {
		expect(
			txCsvRow({
				id: "a",
				kind: "purchase",
				amountCents: -1999,
				orderId: "=cmd",
				createdAt: "2026-12-07T10:00:00.000Z",
			}),
		).toBe("2026-12-07T10:00:00.000Z,purchase,-19.99,'=cmd\r\n");
	});
});
