"use client";

import { startTransition, useOptimistic, useState } from "react";
import { revokeDeviceAction } from "@/app/actions/sessions";
import { Button } from "@/components/ui/Button";
import type { Dictionary } from "@/i18n/dictionaries";
import type { Device } from "@/lib/auth/devices";

type Labels = Dictionary["account"];

// Sessions of this account; revoking one hides its row at once and brings
// it back if the server refuses.
export function DeviceList({ devices, t }: { devices: Device[]; t: Labels }) {
	const [shown, hide] = useOptimistic(devices, (list, id: string) =>
		list.filter((d) => d.id !== id),
	);
	const [failed, setFailed] = useState(false);

	function revoke(id: string) {
		startTransition(async () => {
			hide(id);
			const form = new FormData();
			form.set("id", id);
			const { ok } = await revokeDeviceAction(form).catch(() => ({
				ok: false,
			}));
			startTransition(() => setFailed(!ok));
		});
	}

	return (
		<>
			{failed && (
				<p
					role="alert"
					className="mb-4 rounded-control bg-danger/15 p-3 text-sm text-danger"
				>
					{t.actionFailed}
				</p>
			)}
			<ul className="divide-y divide-white/15">
				{shown.map((d) => (
					<li
						key={d.id}
						className="flex items-center justify-between gap-4 py-3"
					>
						<div className="min-w-0 text-sm">
							<p className="font-bold">
								{d.createdAt.slice(0, 16).replace("T", " ")}
								{d.current && (
									<span className="ml-2 text-success">
										{t.loginHistoryThisDevice}
									</span>
								)}
							</p>
							<p className="truncate text-xs text-muted">
								{d.ipAddress || t.loginHistoryUnknown} ·{" "}
								{d.userAgent || t.loginHistoryUnknown}
							</p>
						</div>
						{!d.current && (
							<Button variant="outline" size="sm" onClick={() => revoke(d.id)}>
								{t.loginHistoryRevoke}
							</Button>
						)}
					</li>
				))}
			</ul>
		</>
	);
}
