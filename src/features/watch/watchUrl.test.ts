import { describe, expect, it } from 'vitest';
import { parseSafeWatchUrl } from './WatchTogetherModal';
import { hasValidAudioMagicBytes } from '../../lib/customSounds';

describe('WatchTogether URL security & audio magic bytes', () => {
  it('allows safe HTTPS YouTube/Shorts/Live/Vimeo/TikTok/Facebook/Instagram/MP4/MP3 URLs and blocks unsafe schemes', () => {
    expect(parseSafeWatchUrl('https://youtu.be/dQw4w9WgXcQ')?.kind).toBe('youtube');
    expect(parseSafeWatchUrl('https://www.youtube.com/watch?v=dQw4w9WgXcQ')?.kind).toBe('youtube');
    expect(parseSafeWatchUrl('https://www.youtube.com/shorts/dQw4w9WgXcQ')?.platform).toBe('YouTube Shorts');
    expect(parseSafeWatchUrl('https://www.youtube.com/live/dQw4w9WgXcQ')?.platform).toBe('YouTube Live');
    expect(parseSafeWatchUrl('https://vimeo.com/123456789')?.kind).toBe('vimeo');
    expect(parseSafeWatchUrl('https://www.tiktok.com/@creator/video/7234567890123456789')?.kind).toBe('tiktok');
    expect(parseSafeWatchUrl('https://www.facebook.com/reel/123456789')?.kind).toBe('social');
    expect(parseSafeWatchUrl('https://www.instagram.com/reel/ABC123def/')?.kind).toBe('social');
    expect(parseSafeWatchUrl('https://example.com/clip.mp4')?.kind).toBe('video');
    expect(parseSafeWatchUrl('https://example.com/track.mp3')?.kind).toBe('audio');
    expect(parseSafeWatchUrl('http://youtu.be/dQw4w9WgXcQ')).toBeNull();
    expect(parseSafeWatchUrl('javascript:alert(1)')).toBeNull();
    expect(parseSafeWatchUrl('data:text/html,<script>alert(1)</script>')).toBeNull();
    expect(parseSafeWatchUrl('file:///C:/Windows/win.ini')).toBeNull();
  });

  it('validates genuine audio magic bytes and rejects fake executables', () => {
    expect(hasValidAudioMagicBytes(new Uint8Array([0x49, 0x44, 0x33, 3, 0, 0, 0, 0, 0, 0, 0, 0]))).toBe('audio/mpeg');
    expect(hasValidAudioMagicBytes(new Uint8Array([0x52, 0x49, 0x46, 0x46, 0, 0, 0, 0, 0x57, 0x41, 0x56, 0x45]))).toBe('audio/wav');
    expect(hasValidAudioMagicBytes(new Uint8Array([0x4f, 0x67, 0x67, 0x53, 0, 0, 0, 0, 0, 0, 0, 0]))).toBe('audio/ogg');
    expect(hasValidAudioMagicBytes(new Uint8Array([0x4d, 0x5a, 0x90, 0, 3, 0, 0, 0, 4, 0, 0, 0]))).toBeNull();
  });
});
