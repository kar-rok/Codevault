import { accountContext, Empty, Title } from "../shared";

// TODO(keys): list delivered keys.
export default async function KeysPage({
	params,
}: PageProps<"/[lang]/account/keys">) {
	const { t } = await accountContext(params);
	return (
		<>
			<Title>{t.nav.keys}</Title>
			<Empty>{t.keysEmpty}</Empty>
		</>
	);
}
