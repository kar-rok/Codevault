// @vitest-environment node
import { crc32 } from "node:zlib";
import sharp from "sharp";
import { describe, expect, it, vi } from "vitest";

vi.mock("sharp", async (importOriginal) => {
	const actual = await importOriginal<{ default: typeof sharp }>();
	return { default: vi.fn(actual.default) };
});

const { AvatarError, MAX_AVATAR_BYTES, processAvatar } = await import(
	"./process-avatar"
);

const solid = (width: number, height: number) =>
	sharp({
		create: { width, height, channels: 3, background: "#3366cc" },
	});

async function photoWithGps() {
	return solid(1000, 600)
		.withExif({
			IFD0: { Make: "MockCam", Copyright: "mock" },
			IFD3: { GPSLatitudeRef: "N", GPSLatitude: "54/1 41/1 0/1" },
		})
		.jpeg()
		.toBuffer();
}

// A real 1×1 PNG whose IHDR claims 100000×100000, with a valid CRC.
async function pngBomb() {
	const png = await solid(1, 1).png().toBuffer();
	const ihdr = png.subarray(12, 29); // chunk type + 13 data bytes
	ihdr.writeUInt32BE(100_000, 4);
	ihdr.writeUInt32BE(100_000, 8);
	png.writeUInt32BE(crc32(ihdr), 29);
	return png;
}

async function expectAvatarError(input: Buffer, reason: string) {
	const err = await processAvatar(input).catch((e: unknown) => e);
	expect(err).toBeInstanceOf(AvatarError);
	expect((err as InstanceType<typeof AvatarError>).reason).toBe(reason);
}

describe("processAvatar", () => {
	it("turns a photo into a 256×256 WebP without metadata", async () => {
		const input = await photoWithGps();
		expect((await sharp(input).metadata()).exif).toBeDefined();

		const meta = await sharp(await processAvatar(input)).metadata();
		expect(meta).toMatchObject({ format: "webp", width: 256, height: 256 });
		expect(meta.exif).toBeUndefined();
		expect(meta.icc).toBeUndefined();
		expect(meta.xmp).toBeUndefined();
	});

	it("accepts PNG, WebP and AVIF", async () => {
		for (const input of [
			await solid(300, 300).png().toBuffer(),
			await solid(300, 300).webp().toBuffer(),
			await solid(300, 300).avif().toBuffer(),
		]) {
			const meta = await sharp(await processAvatar(input)).metadata();
			expect(meta.format).toBe("webp");
		}
	});

	it("refuses an SVG", async () => {
		const svg = Buffer.from(
			'<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"><script>alert(1)</script></svg>',
		);
		await expectAvatarError(svg, "type");
	});

	it("refuses a GIF", async () => {
		await expectAvatarError(await solid(10, 10).gif().toBuffer(), "type");
	});

	it("refuses HTML renamed to an image", async () => {
		const html = Buffer.from("<!doctype html><script>alert(1)</script>");
		await expectAvatarError(html, "decode");
	});

	it("refuses a decompression bomb", async () => {
		await expectAvatarError(await pngBomb(), "decode");
	});

	it("refuses an oversized file before sharp reads it", async () => {
		vi.mocked(sharp).mockClear();
		await expectAvatarError(Buffer.alloc(MAX_AVATAR_BYTES + 1), "size");
		expect(sharp).not.toHaveBeenCalled();
	});
});
