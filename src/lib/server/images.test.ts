import { describe, expect, it } from 'vitest';
import { jpegHeader, whitePng } from '../../../tests/support/png';
import { readImageInfo } from './images';

describe('readImageInfo', () => {
	it('reads a PNG from its own bytes', () => {
		expect(readImageInfo(whitePng(640, 905))).toEqual({ type: 'image/png', width: 640, height: 905 });
	});

	it('reads a JPEG from its frame header, skipping other segments', () => {
		expect(readImageInfo(jpegHeader(1240, 1754))).toEqual({ type: 'image/jpeg', width: 1240, height: 1754 });
	});

	it('refuses anything else, whatever it is called', () => {
		expect(readImageInfo(new TextEncoder().encode('%PDF-1.7 not an image'))).toBeNull();
		expect(readImageInfo(new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg"/>'))).toBeNull();
		expect(readImageInfo(new Uint8Array([0xff, 0xd8, 0xff, 0xd9]))).toBeNull();
		expect(readImageInfo(new Uint8Array())).toBeNull();
	});
});
