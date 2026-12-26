// Only private still images, depth maps, scripts and validated unlisted IDs.
// Content-addressed, create-only staging. Changing the live edition is a separate release.
import { readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { join } from 'node:path';
import assert from 'node:assert/strict';
import { initializeApp } from 'firebase-admin/app';
import { getStorage } from 'firebase-admin/storage';
import { stageFile } from './storybook-storage.mjs';
import { readStories } from './storybook-source.mjs';

const [, , root, mode] = process.argv;
assert(root && [undefined,'--stage-private','--verify'].includes(mode));
const videos = JSON.parse(await readFile(join(root,'youtube.json'),'utf8'));
const {episodes,files,pages,animated,upgraded} = await readStories(root);
assert(episodes.length===22 && pages===369 && files.length===723);
for (const [id,video] of Object.entries(videos)) {
  assert(episodes[Number(id)-1]?.[0] === 'episode-'+id);
  assert(typeof video==='string' && /^[a-zA-Z0-9_-]{11}$/.test(video));
}
const chapters=episodes.map(([,data,date,camera,slides])=>{
  const {book,reading}=JSON.parse(data);
  return {book:{...book,camera:JSON.parse(camera),youtubeId:videos[book.id]},reading,
    releaseAt:+date,slides:JSON.parse(slides)};
});
const hash=(bytes,algorithm='sha256',format='hex')=>createHash(algorithm).update(bytes).digest(format);
const assets=Object.fromEntries(files.map(([id,bytes,date])=>{
  assert(/^(motion-[a-f0-9]{24}|slide-[a-f0-9]{32})$/.test(id));
  return [id,{releaseAt:+date,sha256:hash(bytes)}];
}));
const catalog=Buffer.from(JSON.stringify({chapters,assets}));
const edition=hash(catalog);
const totalBytes=files.reduce((total,[,bytes])=>total+bytes.length,catalog.length);
console.log({edition,pages,animated,upgraded,videoEpisodes:Object.keys(videos),
  storageObjects:files.length+1,totalBytes,firestoreOperations:0});
if(!mode) console.log('Local checks only. No network requests.');
if(mode){
  assert(!process.env.STORAGE_EMULATOR_HOST && !process.env.FIREBASE_STORAGE_EMULATOR_HOST);
  const config=JSON.parse(await readFile('firebase-applet-config.json'));
  assert.equal(config.storageBucket,'gen-lang-client-0036445484.firebasestorage.app');
  const bucket=getStorage(initializeApp({projectId:config.projectId})).bucket(config.storageBucket);
  const [policy]=await bucket.iam.getPolicy({requestedPolicyVersion:3});
  assert(!policy.bindings.some(b=>b.members?.some(m=>['allUsers','allAuthenticatedUsers'].includes(m))));
  async function put(name,bytes,contentType) {
    const file=bucket.file('school-private/storybooks/editions/'+name);
    const meta=await stageFile(file,mode==='--stage-private',()=>
      file.save(bytes,{resumable:false,validation:'md5',preconditionOpts:{ifGenerationMatch:0},
          predefinedAcl:'private',metadata:{contentType,cacheControl:'private,no-store',
            metadata:{schoolPrivate:'true',sha256:hash(bytes)}}}));
    assert(meta.md5Hash===hash(bytes,'md5','base64') && Number(meta.size)===bytes.length &&
      meta.name===file.name && meta.metadata?.schoolPrivate==='true' && meta.metadata.sha256===hash(bytes) &&
      !meta.metadata.firebaseStorageDownloadTokens && meta.contentType===contentType,name);
  }
  let next=0,done=0,stopped=false;
  async function worker(){
    while(!stopped && next<files.length){
      const [id,bytes]=files[next++];
      await put(id,bytes,id.startsWith('slide-')?'image/webp':'application/octet-stream');
      if(++done%100===0) console.log('Verified',done);
    }
  }
  await Promise.all(Array.from({length:3},()=>worker().catch(error=>{stopped=true;throw error;})));
  await put(edition+'.json',catalog,'application/json');
  console.log('Verified',done,'assets and private catalog');
}
