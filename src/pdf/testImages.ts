// Test data: the same tiny picture, 40 x 20 pixels (twice as wide as tall),
// as a PNG and as a JPEG. The JPEG carries EXIF data without an orientation tag.

const PNG_BASE64 =
  "iVBORw0KGgoAAAANSUhEUgAAACgAAAAUCAIAAABwJOjsAAAAKElEQVR42u3NsQ0AAAjDsP7/NPxQBhZH2Z1J+g8F" +
  "DAaDe/gpMBgMrluhrsiamaxWgwAAAABJRU5ErkJggg==";

const JPEG_BASE64 =
  "/9j/4AAQSkZJRgABAQAASABIAAD/4QBMRXhpZgAATU0AKgAAAAgAAYdpAAQAAAABAAAAGgAAAAAAA6ABAAMAAAAB" +
  "AAEAAKACAAQAAAABAAAAKKADAAQAAAABAAAAFAAAAAD/7QA4UGhvdG9zaG9wIDMuMAA4QklNBAQAAAAAAAA4QklN" +
  "BCUAAAAAABDUHYzZjwCyBOmACZjs+EJ+/8AAEQgAFAAoAwEiAAIRAQMRAf/EAB8AAAEFAQEBAQEBAAAAAAAAAAAB" +
  "AgMEBQYHCAkKC//EALUQAAIBAwMCBAMFBQQEAAABfQECAwAEEQUSITFBBhNRYQcicRQygZGhCCNCscEVUtHwJDNi" +
  "coIJChYXGBkaJSYnKCkqNDU2Nzg5OkNERUZHSElKU1RVVldYWVpjZGVmZ2hpanN0dXZ3eHl6g4SFhoeIiYqSk5SV" +
  "lpeYmZqio6Slpqeoqaqys7S1tre4ubrCw8TFxsfIycrS09TV1tfY2drh4uPk5ebn6Onq8fLz9PX29/j5+v/EAB8B" +
  "AAMBAQEBAQEBAQEAAAAAAAABAgMEBQYHCAkKC//EALURAAIBAgQEAwQHBQQEAAECdwABAgMRBAUhMQYSQVEHYXET" +
  "IjKBCBRCkaGxwQkjM1LwFWJy0QoWJDThJfEXGBkaJicoKSo1Njc4OTpDREVGR0hJSlNUVVZXWFlaY2RlZmdoaWpz" +
  "dHV2d3h5eoKDhIWGh4iJipKTlJWWl5iZmqKjpKWmp6ipqrKztLW2t7i5usLDxMXGx8jJytLT1NXW19jZ2uLj5OXm" +
  "5+jp6vLz9PX29/j5+v/bAEMABAQEBAQEBgQEBgkGBgYJDAkJCQkMDwwMDAwMDxIPDw8PDw8SEhISEhISEhUVFRUV" +
  "FRkZGRkZHBwcHBwcHBwcHP/bAEMBBAUFBwcHDAcHDB0UEBQdHR0dHR0dHR0dHR0dHR0dHR0dHR0dHR0dHR0dHR0d" +
  "HR0dHR0dHR0dHR0dHR0dHR0dHf/dAAQAA//aAAwDAQACEQMRAD8A8Xor9Df+FGfC3/oCf+TNz/8AHaP+FGfC3/oC" +
  "f+TNz/8AHa+J/sLEfzL8f8j+n/8AiKuT/wDPqp90f/kzyX9l3/mZv+3L/wBr19Z1yXhbwN4W8F/af+Easvsf2zZ5" +
  "372WTd5e7b/rHbGNx6Y6811tfU4GhKhQjSnur/mfhHFOa0czzWtjsOmoy5bXtfSKXRtbruFFFFdp8uf/0Pv6iiig" +
  "AooooAKKKKAP/9k=";

function decode(base64: string): Uint8Array {
  return Uint8Array.from(atob(base64), (char) => char.charCodeAt(0));
}

export const IMAGE_WIDTH = 40;
export const IMAGE_HEIGHT = 20;

export function pngBytes(): Uint8Array {
  return decode(PNG_BASE64);
}

export function jpegBytes(): Uint8Array {
  return decode(JPEG_BASE64);
}

/**
 * Builds an EXIF (APP1) segment that holds only the orientation tag, in
 * either byte order.
 */
export function exifSegment(orientation: number, littleEndian = false): Uint8Array {
  const segment = new Uint8Array(2 + 2 + 6 + 8 + 2 + 12 + 4);
  const view = new DataView(segment.buffer);
  view.setUint16(0, 0xffe1); // APP1 marker
  view.setUint16(2, segment.length - 2); // segment length, without the marker
  segment.set([0x45, 0x78, 0x69, 0x66, 0, 0], 4); // "Exif\0\0"
  const tiff = 10;
  view.setUint16(tiff, littleEndian ? 0x4949 : 0x4d4d); // byte order
  view.setUint16(tiff + 2, 42, littleEndian); // TIFF magic number
  view.setUint32(tiff + 4, 8, littleEndian); // offset of the directory
  view.setUint16(tiff + 8, 1, littleEndian); // one entry
  view.setUint16(tiff + 10, 0x0112, littleEndian); // tag: orientation
  view.setUint16(tiff + 12, 3, littleEndian); // type: SHORT
  view.setUint32(tiff + 14, 1, littleEndian); // count
  view.setUint16(tiff + 18, orientation, littleEndian); // value
  return segment;
}

/** The test JPEG with an orientation tag inserted right after the start marker. */
export function jpegWithOrientation(orientation: number, littleEndian = false): Uint8Array {
  const jpeg = jpegBytes();
  const exif = exifSegment(orientation, littleEndian);
  const result = new Uint8Array(jpeg.length + exif.length);
  result.set(jpeg.subarray(0, 2));
  result.set(exif, 2);
  result.set(jpeg.subarray(2), 2 + exif.length);
  return result;
}

/** A standalone ArrayBuffer with these bytes, as readFile would return. */
export function toArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
}
