import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeScaledDimensions,
  isSafeImageDataUrl,
  MAX_DIRECT_IMAGE_BYTES,
  MAX_REFERENCE_IMAGE_BYTES,
  shouldSkipRecompression,
  validateReferenceImageFile,
} from './image';

test('validateReferenceImageFile allows raster images under limit and rejects SVG or oversized files', () => {
  assert.equal(validateReferenceImageFile({ type: 'image/jpeg', size: 120_000 }), null);
  assert.equal(validateReferenceImageFile({ type: 'image/png', size: 500_000 }), null);
  assert.equal(validateReferenceImageFile({ type: 'image/webp', size: 80_000 }), null);

  assert.equal(
    validateReferenceImageFile({ type: 'image/svg+xml', size: 2048 }),
    'Please choose a photo (JPG, PNG, or WebP image).'
  );
  assert.equal(
    validateReferenceImageFile({ type: 'application/pdf', size: 2048 }),
    'Please choose a photo (JPG, PNG, or WebP image).'
  );
  assert.equal(
    validateReferenceImageFile({ type: 'image/jpeg', size: 0 }),
    'Selected image file is empty.'
  );
  assert.equal(
    validateReferenceImageFile({ type: 'image/jpeg', size: MAX_REFERENCE_IMAGE_BYTES + 1 }),
    'Image is too large. Please choose a photo under 15 MB.'
  );
});

test('computeScaledDimensions preserves aspect ratio and never upscales small images', () => {
  assert.deepEqual(computeScaledDimensions(800, 600, 1024), { width: 800, height: 600 });
  assert.deepEqual(computeScaledDimensions(4000, 3000, 1024), { width: 1024, height: 768 });
  assert.deepEqual(computeScaledDimensions(2048, 4096, 1024), { width: 512, height: 1024 });
});

test('shouldSkipRecompression keeps compact within-bounds images and compresses large or oversized ones', () => {
  assert.equal(shouldSkipRecompression(50_000, 800, 600, 1024), true);
  assert.equal(shouldSkipRecompression(MAX_DIRECT_IMAGE_BYTES, 1024, 1024, 1024), true);
  assert.equal(shouldSkipRecompression(MAX_DIRECT_IMAGE_BYTES + 1, 800, 600, 1024), false);
  assert.equal(shouldSkipRecompression(50_000, 1600, 1200, 1024), false);
  assert.equal(shouldSkipRecompression(0, 800, 600, 1024), false);
});

test('isSafeImageDataUrl accepts raster base64 image data URLs and blocks unsafe schemes or SVG', () => {
  const validPng =
    'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
  const validJpeg = 'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAMCAgICAgMCAgIDAwMDBAYE';

  assert.equal(isSafeImageDataUrl(validPng), true);
  assert.equal(isSafeImageDataUrl(validJpeg), true);
  assert.equal(isSafeImageDataUrl('data:image/svg+xml;base64,PHN2Zz48L3N2Zz4='), false);
  assert.equal(isSafeImageDataUrl('javascript:alert(1)'), false);
  assert.equal(isSafeImageDataUrl('https://example.com/photo.jpg'), false);
  assert.equal(isSafeImageDataUrl(''), false);
  assert.equal(isSafeImageDataUrl(undefined), false);
});
