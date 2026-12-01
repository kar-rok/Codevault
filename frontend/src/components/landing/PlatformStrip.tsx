import { Gamepad2 } from "lucide-react";
import type { Platform } from "@/lib/mock/landing";

const tints: Record<Platform, string> = {
	steam: "bg-tint-steam",
	steamGift: "bg-tint-steam",
	psn: "bg-tint-psn",
	xbox: "bg-tint-xbox",
	nintendo: "bg-tint-nintendo",
};

type PlatformStripProps = { platform: Platform; label: string };

export function PlatformStrip({ platform, label }: PlatformStripProps) {
	return (
		<div
			className={`flex items-center justify-center gap-1.5 py-[3px] text-[11px] font-bold backdrop-blur-[6px] ${tints[platform]}`}
		>
			<Gamepad2 aria-hidden size={12} />
			{label}
		</div>
	);
}
