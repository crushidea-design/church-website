import { readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import assert from 'node:assert/strict';

export function slideVersion(data, firstEpisode) {
  return createHash('sha256').update('v2:' + firstEpisode + ':').update(data).digest('hex').slice(0, 32);
}

// Parse the two data files as JSON, never as executable JavaScript.
export async function readStories(root) {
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
  const aliases = {};
  let animated = 0, upgraded = 0;
  // The first lesson opened early. Preserve that exact instant for its new assets.
  const release = id => id === 1 ? new Date('2026-12-26T07:18:43+09:00') :
    new Date(Date.parse('2027-01-03T00:00:00+09:00') + (id - 2) * 7 * 86400000);
  const cameraFile = join(root, 'camera.json');
  const cameras = existsSync(cameraFile) ? JSON.parse(await readFile(cameraFile, 'utf8')) : null;
  const drawings = new Map();
  assert([10,22].includes(books.length));
  let pages = 0;
  for (const [i, book] of books.entries()) {
    assert.equal(book.id, i + 1);
    assert(book.pages.length && reading[book.id].length === book.pages.length);
    images.set('cover' + book.id, book.id);
    const releaseAt = release(book.id);
    const data = JSON.stringify({ book, reading: reading[book.id] });
    assert(Buffer.byteLength(data) < 990000);
    const camera = cameras?.[book.id]?.map(item => {
      if (item.project) upgraded++;
      if (book.id <= 10 && item.cue && item.shot?.[6] > 0) {
        animated++;
        return item;
      }
      return { ...item, shot: [100,50,50,100,50,50,0] };
    });
    if (cameras) assert.equal(camera.length,book.pages.length);
    episodes.push(['episode-' + book.id, data, releaseAt, camera && JSON.stringify(camera)]);
    for (const [index, [name]] of book.pages.entries()) {
      assert(/^[a-f0-9]{16}$/.test(name) && reading[book.id][index].length);
      if (!images.has(name)) images.set(name, book.id);
      if (camera) {
        const {key,shot,deep,sign} = camera[index];
        assert(/^[a-f0-9]{24}$/.test(key) && typeof deep === 'boolean' && [-1,1].includes(sign));
        assert(shot.length === 7 && shot.every(Number.isInteger) && shot[6] >= 0 && shot[6] <= 30);
        if (!drawings.has(key)) drawings.set(key, releaseAt);
      }
      pages++;
    }
  }
  const files = [];
  for (const [name, firstEpisode] of images) {
    const data = await readFile(join(root, 'images', name + '.webp'));
    assert(data.length < 990000 && data.toString('ascii', 8, 12) === 'WEBP');
    // A new edition never overwrites an old slide, even for 'cover1' or 'header'.
    const id = cameras ? slideVersion(data, firstEpisode) : name;
    aliases[name] = id;
    files.push(['slide-' + id, data, release(firstEpisode)]);
  }
  // A single private read per picture. Prefix the WebP + depth JPEG with the WebP length.
  for (const [key, date] of drawings) {
    const paper = await readFile(join(root, key + '.webp'));
    const depth = await readFile(join(root, key + '.jpg'));
    assert.equal(createHash('sha256').update(paper).update(depth).digest('hex').slice(0,24),key);
    assert(paper.toString('ascii',8,12)==='WEBP' && depth.readUInt16BE(0)===0xffd8);
    const head = Buffer.alloc(4);
    head.writeUInt32BE(paper.length);
    const data = Buffer.concat([head,paper,depth]);
    assert(data.length < 990000);
    files.push(['motion-' + key, data, date]);
  }

  if (cameras) {
    for (const episode of episodes) {
      const { book } = JSON.parse(episode[1]);
      const names = ['header', 'cover' + book.id, ...book.pages.map(([name]) => name)];
      episode[4] = JSON.stringify(Object.fromEntries(names.map(name => [name, aliases[name]])));
      assert(Buffer.byteLength(episode[1] + episode[3] + episode[4]) < 990000);
    }
  }
  return { episodes, files, pages, animated, upgraded };
}
