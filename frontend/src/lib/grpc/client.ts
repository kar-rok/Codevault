import "server-only";
import {
	type Client,
	createClient,
	type Interceptor,
} from "@connectrpc/connect";
import { createGrpcTransport } from "@connectrpc/connect-node";
import { CatalogService } from "@/gen/codevault/catalog/v1/catalog_service_pb";
import { OrdersService } from "@/gen/codevault/orders/v1/orders_service_pb";
import { RandomNumberService } from "@/gen/codevault/random/v1/random_number_service_pb";
import { backendConfig } from "./config";

let client: Client<typeof RandomNumberService> | undefined;

function backendTransport() {
	const { baseUrl, headers } = backendConfig(process.env);
	const addHeaders: Interceptor = (next) => (req) => {
		for (const [k, v] of Object.entries(headers)) req.header.set(k, v);
		return next(req);
	};
	return createGrpcTransport({ baseUrl, interceptors: [addHeaders] });
}

export function randomNumberClient(): Client<typeof RandomNumberService> {
	client ??= createClient(RandomNumberService, backendTransport());
	return client;
}

let catalog: Client<typeof CatalogService> | undefined;

export function catalogClient(): Client<typeof CatalogService> {
	catalog ??= createClient(CatalogService, backendTransport());
	return catalog;
}

let orders: Client<typeof OrdersService> | undefined;

export function ordersClient(): Client<typeof OrdersService> {
	orders ??= createClient(OrdersService, backendTransport());
	return orders;
}
