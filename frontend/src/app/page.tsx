import { Button } from "@/components/ui/Button";

export default function Home() {
	return (
		<main className="flex flex-1 flex-col items-center justify-center gap-6 p-8">
			<h1 className="text-3xl font-semibold">Codevault</h1>
			<div className="flex gap-3">
				<Button>Primary</Button>
				<Button variant="secondary">Secondary</Button>
			</div>
		</main>
	);
}
