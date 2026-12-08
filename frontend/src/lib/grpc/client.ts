import "server-only";
import { type Client, createClient } from "@connectrpc/connect";
import { createGrpcTransport } from "@connectrpc/connect-node";
import { AuthStoreService } from "@/gen/codevault/auth/v1/auth_store_service_pb";
import { CartService } from "@/gen/codevault/cart/v1/cart_service_pb";
import { CatalogService } from "@/gen/codevault/catalog/v1/catalog_service_pb";
import { OrdersService } from "@/gen/codevault/orders/v1/orders_service_pb";
import { RandomNumberService } from "@/gen/codevault/random/v1/random_number_service_pb";
import { SupportService } from "@/gen/codevault/support/v1/support_service_pb";
import { WalletService } from "@/gen/codevault/wallet/v1/wallet_service_pb";
import { backendConfig } from "./config";
import { authStoreInterceptors, sessionInterceptors } from "./interceptors";

function clientTransport() {
	const { baseUrl, headers } = backendConfig(process.env);
	return createGrpcTransport({
		baseUrl,
		interceptors: authStoreInterceptors(headers),
	});
}

function sessionTransport() {
	const { baseUrl, headers } = backendConfig(process.env);
	return createGrpcTransport({
		baseUrl,
		interceptors: sessionInterceptors(headers),
	});
}

let client: Client<typeof RandomNumberService> | undefined;

export function randomNumberClient(): Client<typeof RandomNumberService> {
	client ??= createClient(RandomNumberService, clientTransport());
	return client;
}

let authStore: Client<typeof AuthStoreService> | undefined;

export function authStoreClient(): Client<typeof AuthStoreService> {
	authStore ??= createClient(AuthStoreService, clientTransport());
	return authStore;
}

let catalog: Client<typeof CatalogService> | undefined;

export function catalogClient(): Client<typeof CatalogService> {
	catalog ??= createClient(CatalogService, sessionTransport());
	return catalog;
}

let orders: Client<typeof OrdersService> | undefined;

export function ordersClient(): Client<typeof OrdersService> {
	orders ??= createClient(OrdersService, sessionTransport());
	return orders;
}

let wallet: Client<typeof WalletService> | undefined;

export function walletClient(): Client<typeof WalletService> {
	wallet ??= createClient(WalletService, sessionTransport());
	return wallet;
}

let support: Client<typeof SupportService> | undefined;

export function supportClient(): Client<typeof SupportService> {
	support ??= createClient(SupportService, sessionTransport());
	return support;
}

let cart: Client<typeof CartService> | undefined;

export function cartClient(): Client<typeof CartService> {
	cart ??= createClient(CartService, sessionTransport());
	return cart;
}
