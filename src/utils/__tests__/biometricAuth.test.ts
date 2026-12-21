import { describe, expect, it } from 'vitest';
import {
  FACE_DESCRIPTOR_LENGTH,
  averageFaceDescriptors,
  base64UrlToBuffer,
  bufferToBase64Url,
  computeCosineSimilarity,
  computeDescriptorDistance,
  computeFrameMotionDelta,
  normalizeVector,
} from '../biometricAuth';

describe('biometricAuth utilities', () => {
  it('round-trips base64url buffers accurately', () => {
    const sample = new Uint8Array([0, 15, 31, 63, 127, 128, 250, 255]);
    const encoded = bufferToBase64Url(sample);
    expect(encoded).not.toMatch(/[+/=]/);
    const decoded = base64UrlToBuffer(encoded);
    expect(Array.from(decoded)).toEqual(Array.from(sample));
  });

  it('normalizes vectors to unit length and handles zero vector safely', () => {
    const v = normalizeVector([3, 4]);
    expect(v[0]).toBeCloseTo(0.6, 5);
    expect(v[1]).toBeCloseTo(0.8, 5);

    const zero = normalizeVector([0, 0, 0]);
    expect(zero).toEqual([0, 0, 0]);
  });

  it('computes cosine similarity and Euclidean distance accurately', () => {
    const a = normalizeVector([1, 2, 3, 4]);
    const same = normalizeVector([1, 2, 3, 4]);
    const orthogonal = normalizeVector([-2, 1, 0, 0]);

    expect(computeCosineSimilarity(a, same)).toBeCloseTo(1, 5);
    expect(computeDescriptorDistance(a, same)).toBeCloseTo(0, 5);
    expect(computeCosineSimilarity(a, orthogonal)).toBeCloseTo(0, 5);
    expect(computeDescriptorDistance(a, orthogonal)).toBeGreaterThan(1);
    expect(computeDescriptorDistance([1, 2], [1])).toBe(Infinity);
  });

  it('averages multiple 128-dim face descriptors into a normalized descriptor', () => {
    const d1 = new Array(FACE_DESCRIPTOR_LENGTH).fill(0);
    const d2 = new Array(FACE_DESCRIPTOR_LENGTH).fill(0);
    d1[0] = 1;
    d2[0] = 1;
    d2[1] = 0.2;

    const avg = averageFaceDescriptors([d1, d2]);
    expect(avg).toHaveLength(FACE_DESCRIPTOR_LENGTH);
    const norm = Math.sqrt(avg.reduce((sum, x) => sum + x * x, 0));
    expect(norm).toBeCloseTo(1, 5);
    expect(computeCosineSimilarity(avg, normalizeVector(d1))).toBeGreaterThan(0.99);
  });

  it('computes frame motion delta for liveness detection', () => {
    const staticPatch = [100, 100, 100, 100];
    const movedPatch = [108, 92, 104, 96];

    expect(computeFrameMotionDelta(staticPatch, staticPatch)).toBe(0);
    expect(computeFrameMotionDelta(staticPatch, movedPatch)).toBeCloseTo(6, 5);
    expect(computeFrameMotionDelta([100], [100, 101])).toBe(0);
  });
});
