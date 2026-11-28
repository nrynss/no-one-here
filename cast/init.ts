export interface ManifestModel {
  id: string;
  path: string;
  sha256: string;
  sizeBytes: number;
  variant?: string;
  condition?: string;
}
export interface Manifest {
  models: ManifestModel[];
}

// Chooses the LFM shard: the shader-f16 one when supported, else the plain q4 one.
export function chooseShard(manifest: Manifest, hasShaderF16: boolean): ManifestModel {
  const lfm = manifest.models.filter((m) => m.id.startsWith('lfm'));
  const f16 = hasShaderF16 ? lfm.find((m) => m.condition === 'shader-f16') : undefined;
  const pick = f16 ?? lfm.find((m) => !m.condition);
  if (!pick) throw new Error('manifest has no usable LFM shard');
  return pick;
}

export async function sha256Hex(buf: ArrayBuffer): Promise<string> {
  const d = new Uint8Array(await crypto.subtle.digest('SHA-256', buf));
  return Array.from(d, (b) => b.toString(16).padStart(2, '0')).join('');
}

// Throws on mismatch. "TBD" (weights not yet mirrored) always fails: unverified weights never load.
export async function verifySha256(buf: ArrayBuffer, expected: string, name: string): Promise<void> {
  if ((await sha256Hex(buf)) !== expected.toLowerCase()) {
    throw new Error(`file corruption detected: ${name}`);
  }
}
