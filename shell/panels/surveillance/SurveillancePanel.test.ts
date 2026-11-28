import { afterEach, describe, expect, it, vi } from 'vitest';
import { flushSync, mount, unmount } from 'svelte';
import SurveillancePanel from '../SurveillancePanel.svelte';

const tick = () => new Promise((r) => setTimeout(r, 0));

function fakeStream() {
  const stop = vi.fn();
  return { stream: { getTracks: () => [{ stop }] } as unknown as MediaStream, stop };
}

function mockCamera(impl: () => Promise<MediaStream>) {
  const getUserMedia = vi.fn(impl);
  Object.defineProperty(navigator, 'mediaDevices', { value: { getUserMedia }, configurable: true });
  return getUserMedia;
}

let cleanup: (() => void) | undefined;
function setup(props: { open: boolean; onerror?: (e: unknown) => void }) {
  const target = document.createElement('div');
  document.body.append(target);
  const comp = mount(SurveillancePanel, { target, props });
  cleanup = () => {
    unmount(comp);
    target.remove();
  };
  return { target };
}
afterEach(() => cleanup?.());

describe('SurveillancePanel', () => {
  it('does nothing while closed', async () => {
    const gum = mockCamera(async () => fakeStream().stream);
    const { target } = setup({ open: false });
    await tick();
    expect(gum).not.toHaveBeenCalled();
    expect(target.querySelector('.cam')).toBeNull();
  });

  it('asks for video only and shows the feed once live', async () => {
    const gum = mockCamera(async () => fakeStream().stream);
    const { target } = setup({ open: true });
    await tick();
    flushSync();
    expect(gum).toHaveBeenCalledWith({ video: true });
    const cam = target.querySelector('.cam') as HTMLElement;
    expect(cam.hidden).toBe(false);
    expect(cam.textContent).toContain('TRACKING');
    expect(cam.textContent).toContain('[ CAM — FEED 01 ]');
    expect(target.querySelector('video')).not.toBeNull();
    expect(target.querySelector('.scan')).not.toBeNull();
  });

  it('never shows the panel when the camera is denied', async () => {
    mockCamera(async () => {
      throw new DOMException('denied', 'NotAllowedError');
    });
    const onerror = vi.fn();
    const { target } = setup({ open: true, onerror });
    await tick();
    flushSync();
    expect(onerror).toHaveBeenCalled();
    expect((target.querySelector('.cam') as HTMLElement).hidden).toBe(true);
  });

  it('stops the camera tracks when closed', async () => {
    const { stream, stop } = fakeStream();
    mockCamera(async () => stream);
    setup({ open: true });
    await tick();
    cleanup?.();
    cleanup = undefined;
    expect(stop).toHaveBeenCalled();
  });
});
