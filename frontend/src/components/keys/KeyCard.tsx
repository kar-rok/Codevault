"use client";

import { Check, Copy, KeyRound, MessageCircleQuestion } from "lucide-react";
import Link from "next/link";
import {
	useEffect,
	useOptimistic,
	useRef,
	useState,
	useTransition,
} from "react";
import {
	type KeyClaim,
	type KeyResult,
	returnKey,
	revealKey,
} from "@/app/actions/keys";
import { Button } from "@/components/ui/Button";
import { PendingLabel } from "@/components/ui/PendingLabel";
import type { Dictionary } from "@/i18n/dictionaries";
import { formatEur } from "@/lib/catalog/format";
import type { KeyView } from "@/lib/orders/backend";

type KeyCardProps = {
	keyView: KeyView;
	owner: KeyClaim;
	lang: string;
	labels: Dictionary["keys"];
};

type Phase = "ready" | "revealing" | "revealed" | "returned";

const initialPhase = (state: KeyView["state"]): Phase =>
	state === "revealed"
		? "revealed"
		: state === "refunded"
			? "returned"
			: "ready";

const isKey = (res: KeyResult): res is KeyView => !("error" in res);

// Scratch card: the code is only in the DOM after the backend reveals it.
export function KeyCard({ keyView, owner, lang, labels }: KeyCardProps) {
	const [key, setKey] = useState(keyView);
	const [phase, setPhase] = useState<Phase>(initialPhase(keyView.state));
	const [coverGone, setCoverGone] = useState(phase !== "ready");
	const [confirming, setConfirming] = useState(false);
	const [message, setMessage] = useState("");
	const [pending, startTransition] = useTransition();
	// Which press is on its way, shown on the pressed button until it settles.
	const [working, setWorking] = useOptimistic<"reveal" | "return" | null>(null);
	const amount = formatEur(key.refundCents);

	useEffect(() => {
		if (phase !== "revealing") return;
		const frame = requestAnimationFrame(() => setPhase("revealed"));
		return () => cancelAnimationFrame(frame);
	}, [phase]);

	useEffect(() => {
		if (phase !== "revealed" || coverGone) return;
		const reduced = window.matchMedia?.("(prefers-reduced-motion: reduce)");
		const id = setTimeout(
			() => setCoverGone(true),
			reduced?.matches ? 0 : 1100,
		);
		return () => clearTimeout(id);
	}, [phase, coverGone]);

	function settle(res: KeyResult, onOk: Phase) {
		if (isKey(res)) {
			setKey(res);
			setPhase(onOk);
			return;
		}
		if (res.key) {
			setKey(res.key);
			setPhase(initialPhase(res.key.state));
		}
		// A pending card refund shows on the card itself, with a retry.
		if (res.error === "refundPending") return;
		setMessage(res.error === "conflict" ? labels.conflict : labels.error);
	}

	function run(action: typeof revealKey, onOk: Phase) {
		setMessage("");
		startTransition(async () => {
			setWorking(action === revealKey ? "reveal" : "return");
			try {
				settle(await action(key.id, owner), onOk);
			} catch {
				setMessage(labels.error);
			}
		});
	}

	return (
		<article className="flex w-full max-w-md flex-col gap-3 rounded bg-card p-5 text-left">
			<header className="flex items-center gap-2">
				<KeyRound aria-hidden="true" className="size-5 text-primary" />
				<div>
					<h3 className="font-bold">{labels.title}</h3>
					<p className="text-sm text-muted">{key.productName}</p>
				</div>
			</header>
			{phase !== "returned" && (
				<CodeSlot
					code={phase === "ready" ? "" : key.code}
					covered={phase !== "revealed"}
					coverGone={coverGone}
					onCoverGone={() => setCoverGone(true)}
				/>
			)}
			{phase === "returned" ? (
				key.refundOwed ? (
					<div className="flex flex-wrap items-center gap-3">
						<p className="font-bold">
							{labels.refundPending.replace("{amount}", amount)}
						</p>
						<Button
							variant="outline"
							size="sm"
							disabled={pending}
							onClick={() => run(returnKey, "returned")}
						>
							<PendingLabel
								pending={working === "return"}
								label={labels.retryRefund}
								pendingLabel={labels.returning}
							/>
						</Button>
					</div>
				) : (
					<p className="font-bold text-success">
						{returnedText(key, labels, amount)}
					</p>
				)
			) : phase === "ready" ? (
				<>
					<p className="text-sm text-muted">{labels.warning}</p>
					<div className="flex gap-2">
						<Button
							disabled={pending}
							onClick={() => run(revealKey, "revealing")}
						>
							<PendingLabel
								pending={working === "reveal"}
								label={labels.reveal}
								pendingLabel={labels.revealing}
							/>
						</Button>
						<Button
							variant="outline"
							disabled={pending}
							onClick={() => setConfirming(true)}
						>
							<PendingLabel
								pending={working === "return"}
								label={labels.return}
								pendingLabel={labels.returning}
							/>
						</Button>
					</div>
				</>
			) : (
				<CodeActions code={key.code} lang={lang} labels={labels} />
			)}
			{message && (
				<p role="alert" className="text-sm text-error">
					{message}
				</p>
			)}
			{confirming && (
				<ConfirmReturn
					labels={labels}
					refundTo={key.refundTo}
					amount={amount}
					onCancel={() => setConfirming(false)}
					onConfirm={() => {
						setConfirming(false);
						run(returnKey, "returned");
					}}
				/>
			)}
		</article>
	);
}

// One node from the first paint: the cover is already on screen when the
// reveal flips its classes, so the transition has a start state to run from.
function CodeSlot({
	code,
	covered,
	coverGone,
	onCoverGone,
}: {
	code: string;
	covered: boolean;
	coverGone: boolean;
	onCoverGone: () => void;
}) {
	return (
		<div className="relative min-h-14 overflow-hidden rounded-control bg-bg-2">
			{code && (
				<code className="block p-3 font-mono text-lg break-all">{code}</code>
			)}
			{!coverGone && (
				<div
					data-testid="key-cover"
					aria-hidden="true"
					onTransitionEnd={onCoverGone}
					className={`absolute inset-0 bg-surface-2 transition-[clip-path,opacity] duration-1000 motion-reduce:transition-none ${
						covered
							? "opacity-100 [clip-path:inset(0)]"
							: "pointer-events-none opacity-0 [clip-path:inset(0_0_0_100%)]"
					}`}
				/>
			)}
		</div>
	);
}

function CodeActions({
	code,
	lang,
	labels,
}: {
	code: string;
	lang: string;
	labels: Dictionary["keys"];
}) {
	const [copied, setCopied] = useState(false);
	return (
		<>
			<div className="flex flex-wrap items-center gap-3">
				<Button
					variant="outline"
					size="sm"
					className="gap-2"
					onClick={async () => {
						await navigator.clipboard.writeText(code);
						setCopied(true);
					}}
				>
					{copied ? (
						<Check aria-hidden="true" className="size-4" />
					) : (
						<Copy aria-hidden="true" className="size-4" />
					)}
					{copied ? labels.copied : labels.copy}
				</Button>
				<Link
					href={`/${lang}/account/tickets`}
					className="flex items-center gap-2 text-sm font-bold text-primary hover:underline"
				>
					<MessageCircleQuestion aria-hidden="true" className="size-4" />
					{labels.ticket}
				</Link>
			</div>
		</>
	);
}

// Says what actually happens: the backend decides where a return's money goes.
function returnedText(
	key: KeyView,
	labels: Dictionary["keys"],
	amount: string,
): string {
	if (key.refundTo === "wallet")
		return labels.returnedWallet.replace("{amount}", amount);
	if (key.refundTo === "card")
		return labels.returnedCard.replace("{amount}", amount);
	return labels.returnedNone;
}

function confirmText(
	refundTo: KeyView["refundTo"],
	labels: Dictionary["keys"],
	amount: string,
): string {
	if (refundTo === "wallet")
		return labels.confirmWallet.replace("{amount}", amount);
	if (refundTo === "card")
		return labels.confirmCard.replace("{amount}", amount);
	return labels.confirmNone;
}

function ConfirmReturn({
	labels,
	refundTo,
	amount,
	onCancel,
	onConfirm,
}: {
	labels: Dictionary["keys"];
	refundTo: KeyView["refundTo"];
	amount: string;
	onCancel: () => void;
	onConfirm: () => void;
}) {
	const ref = useRef<HTMLDialogElement>(null);
	useEffect(() => {
		const dialog = ref.current;
		if (!dialog) return;
		if (typeof dialog.showModal === "function") dialog.showModal();
		else dialog.setAttribute("open", "");
	}, []);
	return (
		<dialog
			ref={ref}
			onClose={onCancel}
			className="m-auto rounded bg-card p-5 text-foreground backdrop:bg-black/60"
		>
			<h4 className="font-bold">{labels.confirmTitle}</h4>
			<p className="mt-2 text-sm text-muted">
				{confirmText(refundTo, labels, amount)}
			</p>
			<div className="mt-4 flex gap-2">
				<Button onClick={onConfirm}>
					{refundTo === "none" ? labels.confirmReturn : labels.confirm}
				</Button>
				<Button variant="outline" onClick={onCancel}>
					{labels.cancel}
				</Button>
			</div>
		</dialog>
	);
}
