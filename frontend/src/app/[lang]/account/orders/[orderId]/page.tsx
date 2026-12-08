import { notFound } from "next/navigation";
import { OrderDetails } from "@/components/account/OrderDetails";
import { accountOrder } from "@/lib/orders/backend";
import { accountContext } from "../../shared";

export default async function OrderDetailsPage({
	params,
}: PageProps<"/[lang]/account/orders/[orderId]">) {
	const { lang, t } = await accountContext(params);
	const { orderId } = await params;
	const order = await accountOrder(orderId);
	if (!order) notFound();
	return <OrderDetails order={order} lang={lang} t={t} />;
}
