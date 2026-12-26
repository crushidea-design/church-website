import type { IncomingMessage, ServerResponse } from 'node:http';
import type { Auth } from 'firebase-admin/auth';
import type { Firestore } from 'firebase-admin/firestore';
import type { Storage } from 'firebase-admin/storage';
import { createHash } from 'node:crypto';
import { isVerifiedOwner } from '../../netlify/functions/_shared/firebase-admin.mjs';

export const storyPrefix = '/api/storybooks/';
const directory = 'school-private/storybooks/editions/';
const edition = 'd79609b0c18ecc120a63204c250c0ebe098f698b69378d71873f13fb36b92c91';
type Bucket = ReturnType<Storage['bucket']>;
type Chapter = {
  book: {id:number; youtubeId?:string};
  reading: unknown;
  slides: Record<string,string>;
  releaseAt: number;
};
export interface Catalog {
  chapters: Chapter[];
  assets: Record<string,{releaseAt:number;sha256:string}>;
}

async function checkedFile(bucket:Bucket, name:string, hash:string) {
  const [bytes]=await bucket.file(directory+name).download();
  if (createHash('sha256').update(bytes).digest('hex')!==hash) throw Error('Edition mismatch');
  return bytes;
}

// Only immutable source bytes are cached. Membership and release time are checked for each request.
let cached: Promise<Catalog> | undefined;
async function readCatalog(bucket:Bucket):Promise<Catalog> {
  cached ??= checkedFile(bucket,edition+'.json',edition)
    .then(bytes=>JSON.parse(bytes.toString('utf8')))
    .catch(err=>{cached=undefined;throw err;});
  return cached;
}

export function readerAccess(member:FirebaseFirestore.DocumentData | undefined) {
  if (member?.role!=='member') return null;
  if (member.isNextGenerationAdmin===true) return 'pastor';
  const roles=Array.isArray(member.departments)?member.departments:[];
  return [member.department,...roles].some(d=>d==='교사'||d==='학부모')?'reader':null;
}

const dateLabel=new Intl.DateTimeFormat('ko-KR',{timeZone:'Asia/Seoul',month:'long',day:'numeric'});
export function libraryFor(catalog:Catalog,cutoff:number) {
  const visible=catalog.chapters.filter(c=>Number.isFinite(c.releaseAt)&&c.releaseAt<=cutoff);
  return {
    books:visible.map(c=>({...c.book,release:dateLabel.format(c.releaseAt)})),
    reading:Object.fromEntries(visible.map(c=>[c.book.id,c.reading])),
    slides:Object.assign({},...visible.map(c=>c.slides)),
  };
}
export function artworkFor(catalog:Catalog,name:string,cutoff:number) {
  if(!/^(motion-[a-f0-9]{24}|slide-[a-f0-9]{32})$/.test(name)) return null;
  const file=catalog.assets[name];
  return file && Number.isFinite(file.releaseAt) && file.releaseAt<=cutoff ? file : null;
}

export async function serveStories(path:string,req:IncomingMessage,res:ServerResponse,
  services:{auth:Auth;db:Firestore;bucket:Bucket}) {
  const finish=(status:number)=>{res.statusCode=status;res.end();};
  res.setHeader('Cache-Control','private, no-store, no-transform');
  res.setHeader('Cross-Origin-Resource-Policy','same-origin');
  res.setHeader('X-Content-Type-Options','nosniff');
  if(req.method!=='GET') return finish(405);
  if(req.headers['sec-fetch-site'] && req.headers['sec-fetch-site']!=='same-origin')return finish(403);
  const token=req.headers.authorization?.match(/^Bearer (\S+)$/)?.[1];
  if(!token) return finish(401);
  const user=await services.auth.verifyIdToken(token,true).catch(()=>null);
  if(!user)return finish(401);
  try{
    const role=isVerifiedOwner(user)?'pastor':readerAccess(
      (await services.db.doc('next_generation_members/'+user.uid).get()).data());
    if(!role)return finish(403);
    const cutoff=role==='pastor'?Infinity:Date.now();
    const name=path.slice(storyPrefix.length);
    const catalog=await readCatalog(services.bucket);
    if(name==='library'){
      res.setHeader('Content-Type','application/json; charset=utf-8');
      res.end(JSON.stringify(libraryFor(catalog,cutoff)));
      return;
    }
    const file=artworkFor(catalog,name,cutoff);
    if(!file)return finish(404);
    const bytes=await checkedFile(services.bucket,name,file.sha256);
    res.setHeader('Content-Type',name.startsWith('motion-')?'application/octet-stream':'image/webp');
    res.end(bytes);
  }catch{
    if (!res.headersSent) return finish(503);
    res.destroy();
  }
}
