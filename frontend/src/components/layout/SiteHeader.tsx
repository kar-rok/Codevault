import { Heart, ShoppingCart, User } from "lucide-react";
import Link from "next/link";
import {
	SearchInline,
	SearchOverlay,
	SearchProvider,
} from "@/components/search/Search";
import type { Dictionary } from "@/i18n/dictionaries";
import type { SessionUser } from "@/lib/auth/store";
import { AccountMenu } from "./AccountMenu";
import { CategoryNav } from "./CategoryNav";
import { HeaderModeProvider } from "./HeaderMode";
import { Logo } from "./Logo";
import { MobileMenu } from "./MobileMenu";

type SiteHeaderProps = {
	dict: Dictionary;
	lang: string;
	user?: SessionUser | null;
};

const iconLink =
	"flex size-10 items-center justify-center text-muted-2 hover:text-foreground";

export function SiteHeader({ dict, lang, user }: SiteHeaderProps) {
	const h = dict.header;
	return (
		<HeaderModeProvider>
			<SearchProvider
				labels={dict.search}
				platforms={dict.platforms}
				lang={lang}
			>
				<header>
					<div className="bg-surface">
						<div className="flex items-center gap-(--header-gap) page-x py-(--header-py)">
							<div className="-ml-2 auto-md:hidden wide:hidden">
								<MobileMenu labels={h} nav={dict.nav} lang={lang} />
							</div>
							<Link href={`/${lang}`} className="shrink-0">
								<Logo label={h.home} />
							</Link>
							<SearchInline />
							<span className="inline text-sm whitespace-nowrap text-muted-2 max-desk:hidden compact:hidden auto-sm:hidden">
								{h.locale}
							</span>
							<div className="flex items-center gap-1">
								<SearchOverlay />
								<Link
									href={`/${lang}/wishlist`}
									aria-label={h.wishlist}
									className={iconLink}
								>
									<Heart aria-hidden size={22} />
								</Link>
								<Link
									href={`/${lang}/cart`}
									aria-label={h.cart}
									className={iconLink}
								>
									<ShoppingCart aria-hidden size={22} />
								</Link>
								{!user && (
									<Link
										href={`/${lang}/login`}
										aria-label={h.login}
										className={`${iconLink} -mr-2 auto-md:hidden wide:hidden`}
									>
										<User aria-hidden size={22} />
									</Link>
								)}
							</div>
							{user ? (
								<AccountMenu
									labels={dict.accountMenu}
									lang={lang}
									username={user.username}
								/>
							) : (
								<div className="flex items-center gap-2 compact:hidden auto-sm:hidden text-sm font-bold whitespace-nowrap ">
									<Link
										href={`/${lang}/login`}
										className="flex items-center gap-1.5 hover:text-primary"
									>
										<User aria-hidden size={20} />
										{h.login}
									</Link>
									<span aria-hidden="true" className="text-muted">
										|
									</span>
									<Link
										href={`/${lang}/register`}
										className="hover:text-primary"
									>
										{h.register}
									</Link>
								</div>
							)}
						</div>
					</div>
					<CategoryNav nav={dict.nav} lang={lang} />
				</header>
			</SearchProvider>
		</HeaderModeProvider>
	);
}
