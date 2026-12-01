import { notFound } from "next/navigation";

// Every route except the landing page is a 404 for now.
export default function CatchAll() {
	notFound();
}
