// @vitest-environment node
import type { Interceptor, UnaryRequest } from "@connectrpc/connect";
import { describe, expect, it, vi } from "vitest";

const transports = vi.hoisted(() => [] as { interceptors: Interceptor[] }[]);

vi.mock("@connectrpc/connect-node", async (importOriginal) => {
	const real =
		await importOriginal<typeof import("@connectrpc/connect-node")>();
	return {
		...real,
		createGrpcTransport: (
			opts: Parameters<typeof real.createGrpcTransport>[0],
		) => {
			transports.push({ interceptors: opts.interceptors ?? [] });
			return real.createGrpcTransport(opts);
		},
	};
});

vi.mock("./session-headers", () => ({
	sessionHeaders: async () => ({ "x-session-token": "raw-token" }),
}));

import {
	authStoreClient,
	catalogClient,
	ordersClient,
	randomNumberClient,
} from "./client";

async function sentHeaders(interceptors: Interceptor[]): Promise<Headers> {
	const req = { header: new Headers() } as unknown as UnaryRequest;
	let sent = new Headers();
	const terminal = async (r: UnaryRequest) => {
		sent = r.header;
		return {} as never;
	};
	const chain = interceptors.reduceRight<typeof terminal>(
		(next, interceptor) => interceptor(next as never) as never,
		terminal,
	);
	await chain(req);
	return sent;
}

async function headersOfNewClient(build: () => unknown): Promise<Headers> {
	const before = transports.length;
	build();
	expect(transports.length).toBe(before + 1);
	return sentHeaders(transports[before].interceptors);
}

describe("grpc clients", () => {
	it("reuses one client across calls", () => {
		expect(randomNumberClient()).toBe(randomNumberClient());
	});

	it("builds the auth store client without session headers", async () => {
		const headers = await headersOfNewClient(authStoreClient);
		expect(headers.has("x-session-token")).toBe(false);
	});

	it("builds the orders and catalog clients with session headers", async () => {
		expect(
			(await headersOfNewClient(ordersClient)).get("x-session-token"),
		).toBe("raw-token");
		expect(
			(await headersOfNewClient(catalogClient)).get("x-session-token"),
		).toBe("raw-token");
	});
});
