import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import { stageFile } from '../scripts/storybook-storage.mjs';

describe('storybooks cost controls', () => {
  it('blocks the retired production flag and remote emulator hosts before loading any data', () => {
    for (const [flag, host, message] of [
      ['--publish-private','','Production Firestore import disabled'],
      ['--emulator','127.0.0.1:8080.example.com','Local emulator required'],
      ['--emulator','','Local emulator required']
    ]) {
      const result = spawnSync(process.execPath, ['scripts/import-storybooks.mjs','no-fixture',flag], {
        encoding: 'utf8', env: {FIRESTORE_EMULATOR_HOST: host}
      });
      expect(result.status).not.toBe(0);
      expect(result.stderr).toContain(message);
    }
    expect(readFileSync('scripts/stage-storybooks.mjs','utf8')).not.toContain('firebase-admin/firestore');
  });
  it('checks existing objects once and never uploads them again', async () => {
    const getMetadata = vi.fn().mockResolvedValue([{size:10}]);
    const create = vi.fn();
    expect(await stageFile({getMetadata},true,create)).toEqual({size:10});
    expect(getMetadata).toHaveBeenCalledOnce();
    expect(create).not.toHaveBeenCalled();
  });
  it('only creates a missing object in upload mode and verifies it', async () => {
    const getMetadata = vi.fn().mockRejectedValueOnce({code:404}).mockResolvedValue([{size:10}]);
    const create = vi.fn();
    expect(await stageFile({getMetadata},true,create)).toEqual({size:10});
    expect(create).toHaveBeenCalledOnce();
    expect(getMetadata).toHaveBeenCalledTimes(2);
  });
  it('does not turn denial, throttling, outage or a verification miss into a write', async () => {
    for (const code of [403,404,429,503]) {
      const getMetadata = vi.fn().mockRejectedValue({code});
      const create = vi.fn();
      await expect(stageFile({getMetadata},code!==404,create)).rejects.toEqual({code});
      expect(create).not.toHaveBeenCalled();
      expect(getMetadata).toHaveBeenCalledOnce();
    }
  });
});
