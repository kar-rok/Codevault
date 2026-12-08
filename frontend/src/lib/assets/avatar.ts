"use server";

import { randomBytes } from "node:crypto";
import { refresh } from "next/cache";
import { headers } from "next/headers";
import { getAuth } from "@/lib/auth/auth";
import { isDemoEmail } from "@/lib/auth/demo-account";
import { currentSession } from "@/lib/auth/session";
import { assetEnv } from "./asset-env";
import { AvatarError, MAX_AVATAR_BYTES, processAvatar } from "./process-avatar";
import { deleteObject, putObject } from "./storage";
import { assetURL } from "./url";

export type UploadAvatarResult =
	| { ok: true; url: string }
	| { ok: false; error: "auth" | "demo" | "type" | "size" | "failed" };

type UploadError = Extract<UploadAvatarResult, { ok: false }>["error"];

const refuse = (error: UploadError): UploadAvatarResult => ({
	ok: false,
	error,
});

// Signed-in users only, never the shared demo account. The file is
// re-encoded before it reaches the bucket; the old avatar goes once the new
// one is set.
export async function uploadAvatar(
	formData: FormData,
): Promise<UploadAvatarResult> {
	const session = await currentSession();
	if (!session) return refuse("auth");
	const { id: userId, email, image: oldImage } = session.user;
	if (isDemoEmail(email)) return refuse("demo");

	const file = formData.get("avatar");
	if (!(file instanceof File)) return refuse("type");
	if (file.size > MAX_AVATAR_BYTES) return refuse("size");

	const processed = await processUpload(file);
	if (typeof processed === "string") return refuse(processed);

	const baseURL = assetEnv(process.env).baseURL;
	const key = `${avatarFolder(userId)}${randomBytes(16).toString("hex")}.webp`;
	const url = assetURL(key, baseURL) as string;
	try {
		await putObject(key, processed, "image/webp");
	} catch (err) {
		logFailure("upload", err);
		return refuse("failed");
	}
	try {
		await getAuth().api.updateUser({
			body: { image: url },
			headers: await headers(),
		});
	} catch (err) {
		logFailure("update user", err);
		await deleteQuietly(key);
		return refuse("failed");
	}
	const oldKey = ownAvatarKey(oldImage, userId, baseURL);
	if (oldKey) await deleteQuietly(oldKey);
	// The header and the settings page show it: re-render the current page.
	refresh();
	return { ok: true, url };
}

async function processUpload(file: File): Promise<Buffer | UploadError> {
	try {
		return await processAvatar(Buffer.from(await file.arrayBuffer()));
	} catch (err) {
		if (!(err instanceof AvatarError)) {
			logFailure("process", err);
			return "failed";
		}
		return err.reason === "size" ? "size" : "type";
	}
}

const avatarFolder = (userId: string) => `avatars/${userId}/`;

const AVATAR_FILE = /^[0-9a-f]{32}\.webp$/;

// Only a name this action made, in the user's own folder on our asset host:
// users can set `image` to any string through Better Auth, so a crafted
// value (e.g. with "../") must never pick what is deleted.
function ownAvatarKey(
	image: string | null | undefined,
	userId: string,
	baseURL: string,
): string | null {
	const prefix = assetURL(avatarFolder(userId), baseURL) as string;
	if (!image?.startsWith(prefix)) return null;
	const file = image.slice(prefix.length);
	return AVATAR_FILE.test(file) ? avatarFolder(userId) + file : null;
}

async function deleteQuietly(key: string) {
	try {
		await deleteObject(key);
	} catch (err) {
		logFailure("delete", err);
	}
}

function logFailure(step: string, err: unknown) {
	console.error(
		`[avatar] ${step} failed:`,
		err instanceof Error ? err.message : "unknown error",
	);
}
