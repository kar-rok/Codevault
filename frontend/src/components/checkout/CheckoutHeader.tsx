import { Check } from "lucide-react";
import Link from "next/link";
import { Logo } from "@/components/layout/Logo";
import type { Dictionary } from "@/i18n/dictionaries";
import type { CheckoutStep } from "./steps";

type CheckoutHeaderProps = {
	dict: Dictionary;
	lang: string;
	step: CheckoutStep;
};

// Distraction-free header for /checkout: logo, progress, locale.
export function CheckoutHeader({ dict, lang, step }: CheckoutHeaderProps) {
	const s = dict.checkout.steps;
	const steps = [s.cart, s.payment, s.product];
	return (
		<header className="bg-surface">
			<div className="flex flex-wrap items-center justify-between gap-4 page-x py-4">
				<Link href={`/${lang}`} className="shrink-0">
					<Logo label={dict.header.home} />
				</Link>
				<ol
					aria-label={s.label}
					className="flex items-center gap-2 text-sm max-md:order-last max-md:w-full"
				>
					{steps.map((label, i) => {
						const n = i + 1;
						const done = n < step;
						const current = n === step;
						return (
							<li
								key={label}
								aria-current={current ? "step" : undefined}
								data-done={done || undefined}
								className={`flex items-center gap-2 ${current ? "font-bold text-foreground" : "text-muted"}`}
							>
								{i > 0 && (
									<span
										aria-hidden="true"
										className="h-px w-6 bg-muted sm:w-12"
									/>
								)}
								<span
									aria-hidden="true"
									className={`flex size-6 items-center justify-center rounded-full text-xs ${
										done
											? "bg-success text-bg-1"
											: current
												? "bg-primary text-primary-foreground"
												: "border border-muted"
									}`}
								>
									{done ? <Check className="size-4" /> : n}
								</span>
								{label}
							</li>
						);
					})}
				</ol>
				<span className="text-sm whitespace-nowrap text-muted-2">
					{dict.header.locale}
				</span>
			</div>
		</header>
	);
}
