import "server-only";
import sharp from "sharp";

export const MAX_AVATAR_BYTES = 4 * 1024 * 1024;
export const AVATAR_SIZE = 256;
const MAX_INPUT_PIXELS = 40_000_000;
// Detected by sharp from the bytes, never the declared type. AVIF reports as heif.
const ACCEPTED_FORMATS = new Set(["jpeg", "png", "webp", "heif"]);

export type AvatarErrorReason = "type" | "size" | "decode";

export class AvatarError extends Error {
	constructor(readonly reason: AvatarErrorReason) {
		super(`avatar refused: ${reason}`);
		this.name = "AvatarError";
	}
}

// Re-encodes the upload so only freshly drawn pixels reach the bucket: no
// EXIF, GPS, ICC or XMP (sharp drops metadata unless withMetadata is called).
export async function processAvatar(input: Buffer): Promise<Buffer> {
	if (input.length > MAX_AVATAR_BYTES) throw new AvatarError("size");
	await checkFormat(input);
	try {
		return await decoder(input)
			.rotate()
			.resize(AVATAR_SIZE, AVATAR_SIZE, { fit: "cover" })
			.webp({ quality: 80 })
			.toBuffer();
	} catch {
		throw new AvatarError("decode");
	}
}

function decoder(input: Buffer) {
	return sharp(input, { limitInputPixels: MAX_INPUT_PIXELS, failOn: "error" });
}

async function checkFormat(input: Buffer) {
	const meta = await decoder(input)
		.metadata()
		.catch(() => {
			throw new AvatarError("decode");
		});
	if (!meta.format || !ACCEPTED_FORMATS.has(meta.format))
		throw new AvatarError("type");
	// The header can lie; the pixel limit also stops the decode itself.
	if ((meta.width ?? 0) * (meta.height ?? 0) > MAX_INPUT_PIXELS)
		throw new AvatarError("decode");
}
