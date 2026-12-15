// Keep the source directory outside the deployed site. Never import executable code from it.
// node scripts/import-storybooks.mjs <source-dir> [--emulator | --publish-private]
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import assert from 'node:assert/strict';
import { initializeApp } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';

const [, , root, mode] = process.argv;
assert(root && [undefined, '--emulator', '--publish-private'].includes(mode));
async function readData(name, variable) {
  const file = (await readFile(join(root, name), 'utf8')).trim();
  const prefix = 'window.' + variable + ' = ';
  assert(file.startsWith(prefix) && file.endsWith(';'));
  return JSON.parse(file.slice(prefix.length, -1));
}
const books = await readData('catalog.js', 'storybookCatalog');
const reading = await readData('reading.js', 'storybookReading');
const images = new Map([['header', 1]]);
const episodes = [];
const release = id => new Date(Date.parse('2026-12-27T00:00:00+09:00') + (id - 1) * 7 * 86400000);
assert.equal(books.length, 10);
let pages = 0;
for (const [i, book] of books.entries()) {
  assert.equal(book.id, i + 1);
  assert(book.pages.length && reading[book.id].length === book.pages.length);
  images.set('cover' + book.id, book.id);
  const releaseAt = release(book.id);
  const data = JSON.stringify({ book, reading: reading[book.id] });
  assert(Buffer.byteLength(data) < 990000);
  episodes.push(['episode-' + book.id, data, releaseAt]);
  for (const [index, [name]] of book.pages.entries()) {
    assert(/^[a-f0-9]{16}$/.test(name) && reading[book.id][index].length);
    if (!images.has(name)) images.set(name, book.id);
    pages++;
  }
}
const files = [];
for (const [name, firstEpisode] of images) {
  const data = await readFile(join(root, 'images', name + '.webp'));
  assert(data.length < 990000 && data.toString('ascii', 8, 12) === 'WEBP');
  files.push(['slide-' + name, data, release(firstEpisode)]);
}
console.log('KST release dates', episodes.map(([, , date]) => new Date(+date + 9 * 3600000).toISOString().slice(0, 10)));
console.log({ stories: books.length, pages, images: files.length });
if (mode) {
  const demo = mode === '--emulator';
  if (demo) assert.match(process.env.FIRESTORE_EMULATOR_HOST || '', /^127\.0\.0\.1:\d+$/);
  else assert(!process.env.FIRESTORE_EMULATOR_HOST);
  const config = JSON.parse(await readFile('firebase-applet-config.json', 'utf8'));
  const projectId = demo ? 'demo-church-review' : config.projectId;
  const app = initializeApp({ projectId });
  const db = demo ? getFirestore(app) : getFirestore(app, config.firestoreDatabaseId);
  const collection = db.collection('next_generation_storybooks');
  async function store([id, data, releaseAt]) {
    const ref = collection.doc(id);
    try { await ref.create({ data, releaseAt }); }
    catch (error) { if (error.code !== 6) throw new Error('Could not create ' + id + ' (' + error.code + ')'); }
    // Do not overwrite existing versions, even when resuming a partial upload.
    const snapshot = await ref.get();
    if (snapshot.get('releaseAt')?.toMillis() !== +releaseAt) throw new Error('Release date mismatch: ' + id);
    const saved = snapshot.get('data');
    if (Buffer.isBuffer(data) ? !data.equals(saved) : data !== saved) throw new Error('Content mismatch: ' + id);
  }
  for (let i = 0; i < files.length; i += 6) await Promise.all(files.slice(i, i + 6).map(store));
  await Promise.all(episodes.map(store));
  console.log('Verified all documents in', projectId, files.length + episodes.length);
  await db.terminate();
}
