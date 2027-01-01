import { describe, expect, it } from 'vitest';
import { galleryImageType } from './GallerySection';

describe('gallery image groups', () => {
  it('uses the supplied category even when its dimensions resemble another group', () => {
    expect(galleryImageType({ imageType: 'LOGO', width: 1000, height: 500 })).toBe('Logo');
    expect(galleryImageType({ imageType: 'Poster', width: 1000, height: 500 })).toBe('Poster');
  });

  it('keeps older untyped images organized by shape without inventing categories', () => {
    expect(galleryImageType({ width: 500, height: 750 })).toBe('Portrait');
    expect(galleryImageType({ aspectRatio: 1.78 })).toBe('Landscape');
    expect(galleryImageType({})).toBe('Image');
  });
});
