// Reads the type and size of an uploaded template image from its own bytes. The browser's file
// name and declared type are never trusted: only PNG and JPEG files that really are PNG or JPEG
// are accepted.

export type ImageInfo = { type: 'image/png' | 'image/jpeg'; width: number; height: number };

const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

function readPng(bytes: Uint8Array): ImageInfo | null {
	if (bytes.length < 24) return null;
	if (!PNG_SIGNATURE.every((b, i) => bytes[i] === b)) return null;
	// The first chunk must be IHDR, holding width and height as big-endian 32-bit numbers
	if (String.fromCharCode(...bytes.subarray(12, 16)) !== 'IHDR') return null;
	const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
	return { type: 'image/png', width: view.getUint32(16), height: view.getUint32(20) };
}

// Start-of-frame markers that carry the image size (baseline, progressive and the rarer kinds)
const SOF_MARKERS = new Set([0xc0, 0xc1, 0xc2, 0xc3, 0xc5, 0xc6, 0xc7, 0xc9, 0xca, 0xcb, 0xcd, 0xce, 0xcf]);

function readJpeg(bytes: Uint8Array): ImageInfo | null {
	if (bytes.length < 4 || bytes[0] !== 0xff || bytes[1] !== 0xd8) return null;
	const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
	let i = 2;
	while (i + 4 <= bytes.length) {
		if (bytes[i] !== 0xff) return null;
		const marker = bytes[i + 1];
		if (marker === 0xff) {
			i += 1; // padding
			continue;
		}
		if (marker === 0xd8 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) {
			i += 2; // markers without a length
			continue;
		}
		if (marker === 0xd9 || marker === 0xda) return null; // end of image or image data before any size
		const length = view.getUint16(i + 2);
		if (length < 2) return null;
		if (SOF_MARKERS.has(marker)) {
			if (i + 9 > bytes.length) return null;
			return { type: 'image/jpeg', height: view.getUint16(i + 5), width: view.getUint16(i + 7) };
		}
		i += 2 + length;
	}
	return null;
}

/** The image's real type and size, or null when it is not a readable PNG or JPEG. */
export function readImageInfo(bytes: Uint8Array): ImageInfo | null {
	const info = readPng(bytes) ?? readJpeg(bytes);
	if (!info || info.width <= 0 || info.height <= 0) return null;
	return info;
}
