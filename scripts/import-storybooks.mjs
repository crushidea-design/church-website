// Keep the source directory outside the deployed site. Never import executable code from it.
// node scripts/import-storybooks.mjs <source-dir> [--emulator | --publish-private]
import { readFile } from 'node:fs/promises';
import { readStories } from './storybook-source.mjs';
import assert from 'node:assert/strict';
import { initializeApp } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';

const [, , root, mode] = process.argv;
assert(root && [undefined, '--emulator', '--publish-private'].includes(mode));
const { episodes, files, pages, animated, upgraded } = await readStories(root);
console.log('KST release dates', episodes.map(([, , date]) => new Date(+date + 9 * 3600000).toISOString().slice(0, 10)));
console.log({ stories: episodes.length, pages, images: files.length, upgraded, animated });
if (mode) {
  const demo = mode === '--emulator';
  if (demo) assert.match(process.env.FIRESTORE_EMULATOR_HOST || '', /^127\.0\.0\.1:\d+$/);
  else assert(!process.env.FIRESTORE_EMULATOR_HOST);
  const config = JSON.parse(await readFile('firebase-applet-config.json', 'utf8'));
  const projectId = demo ? 'demo-church-review' : config.projectId;
  const app = initializeApp({ projectId });
  const db = demo ? getFirestore(app) : getFirestore(app, config.firestoreDatabaseId);
  const collection = db.collection('next_generation_storybooks');
  async function store([id, data, releaseAt, camera, slides]) {
    const ref = collection.doc(id);
    try { await ref.create(camera ? { data, releaseAt, camera, slides } : { data, releaseAt }); }
    catch (error) { if (error.code !== 6) throw new Error('Could not create ' + id + ' (' + error.code + ')'); }
    // Do not overwrite existing versions, even when resuming a partial upload.
    const snapshot = await ref.get();
    if (snapshot.get('releaseAt')?.toMillis() !== +releaseAt) throw new Error('Release date mismatch: ' + id);
    const saved = snapshot.get('data');
    if (Buffer.isBuffer(data) ? !data.equals(saved) : data !== saved) throw new Error('Content mismatch: ' + id);
    // Publish the index only after every immutable asset has been verified.
    // Do not change the approved manuscript, schedule or the old slide documents.
    if (camera && (snapshot.get('camera') !== camera || snapshot.get('slides') !== slides)) {
      await ref.update({ camera, slides }, { lastUpdateTime: snapshot.updateTime });
      const checked = await ref.get();
      if (checked.get('camera') !== camera || checked.get('slides') !== slides) {
        throw new Error('Edition mismatch: ' + id);
      }
    }
  }
  for (let i = 0; i < files.length; i += 6) await Promise.all(files.slice(i, i + 6).map(store));
  await Promise.all(episodes.map(store));
  console.log('Verified all documents in', projectId, files.length + episodes.length);
  await db.terminate();
}
