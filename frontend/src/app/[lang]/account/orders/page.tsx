import { accountContext, Empty, Title } from "../shared";

// TODO(checkout): list real orders.
export default async function OrdersPage({
	params,
}: PageProps<"/[lang]/account/orders">) {
	const { t } = await accountContext(params);
	return (
		<>
			<Title>{t.nav.orders}</Title>
			<Empty>{t.ordersEmpty}</Empty>
		</>
	);
}
