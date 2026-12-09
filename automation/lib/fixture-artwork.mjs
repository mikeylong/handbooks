import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {sha256} from './collection-runtime.mjs';

// Only the reader copy of a byte-identical chapter illustration can be omitted.
function artworkPaths(root, id, name) {
  assert.match(id, /^[a-z0-9-]+$/);
  assert.match(name, /^chapter-\d+\.png$/);
  const source = path.join(id, 'assets/chapter-art/dark', name);
  const original = path.join(root, source);
  const directory = path.join(root, id, 'reader/assets/dark');
  const parent = path.dirname(directory);
  assert.equal(fs.realpathSync(parent), parent);
  if (fs.existsSync(directory)) assert.equal(fs.realpathSync(directory), directory);
  assert.equal(fs.realpathSync(original), original);
  return {source, original, reader: path.join(directory, name)};
}

export function packArtwork(root, editions, staging) {
  const copies = [];
  for (const {id} of editions) {
    const directory = path.join(root, id, 'reader/assets/dark');
    if (!fs.existsSync(directory)) continue;
    for (const name of fs.readdirSync(directory).sort()) {
      if (!/^chapter-\d+\.png$/.test(name) ||
          !fs.existsSync(path.join(root, id, 'assets/chapter-art/dark', name))) continue;
      const {original, reader} = artworkPaths(root, id, name);
      const stat = fs.lstatSync(reader);
      assert(stat.isFile());
      const hash = sha256(reader);
      if (hash !== sha256(original)) continue;
      const retained = path.join(staging, id, 'duplicate-artwork', name);
      fs.mkdirSync(path.dirname(retained), {recursive: true});
      fs.renameSync(reader, retained);
      copies.push({id, name, bytes: stat.size, sha256: hash});
    }
  }
  return copies;
}

export function restoreArtwork(root, input) {
  const restored = [];
  for (const {id, name, bytes, sha256: hash} of input.artworkCopies ?? []) {
    assert(input.books.some(book => book.id === id));
    const {source, original, reader} = artworkPaths(root, id, name);
    assert.deepEqual(input.files[source], {bytes, sha256: hash});
    assert.equal(fs.statSync(original).size, bytes);
    assert.equal(sha256(original), hash, 'Fixture artwork source changed');
    // The managed archive carries regular files only, so empty directories disappear.
    const directory = path.dirname(reader);
    if (!fs.existsSync(directory)) fs.mkdirSync(directory);
    assert.equal(fs.realpathSync(directory), directory);
    fs.copyFileSync(original, reader, fs.constants.COPYFILE_EXCL);
    assert.equal(sha256(reader), hash, 'Restored fixture artwork changed');
    restored.push({path: path.relative(root, reader), bytes, sha256: hash});
  }
  return restored;
}
