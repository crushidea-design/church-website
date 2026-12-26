import { expect, it, describe } from 'vitest';
import { readFileSync } from 'node:fs';
import { artworkFor, libraryFor, readerAccess, serveStories, type Catalog } from '../firebase-functions/src/storybooks';
import { slideVersion } from '../scripts/storybook-source.mjs';

const art = 'motion-' + 'f'.repeat(24);
const catalog:Catalog={
  chapters: [
    {book:{id:1,youtubeId:'abcdefghijk'},releaseAt:100,reading:['one'],slides:{cover1:'first'}},
    {book:{id:2},releaseAt:200,reading:['two'],slides:{cover2:'second'}},
  ],
  assets:{[art]:{releaseAt:200,sha256:'test'}},
};

describe('Sunday school stories',()=>{
  it('checks membership and roles',()=>{
    expect(readerAccess(undefined)).toBeNull();
    expect(readerAccess({role:'pending',isNextGenerationAdmin:true})).toBeNull();
    expect(readerAccess({role:'member',department:'학생'})).toBeNull();
    expect(readerAccess({role:'member',department:'교사'})).toBe('reader');
    expect(readerAccess({role:'member',departments:['청년','학부모']})).toBe('reader');
    expect(readerAccess({role:'member',isNextGenerationAdmin:true})).toBe('pastor');
  });
  it('never returns unreleased scripts, links or art',()=>{
    expect(libraryFor(catalog,99)).toEqual({books:[],reading:{},slides:{}});
    const first=libraryFor(catalog,100);
    expect(first.books).toHaveLength(1);
    expect(first.books[0].youtubeId).toBe('abcdefghijk');
    expect(first.reading).toEqual({1:['one']});
    expect(first.slides).toEqual({cover1:'first'});
    expect(artworkFor(catalog,art,199)).toBeNull();
    expect(artworkFor(catalog,art,200)).toEqual(catalog.assets[art]);
    expect(artworkFor(catalog,'../'+art,Infinity)).toBeNull();
    expect(libraryFor(catalog,Infinity).books[1].youtubeId).toBeUndefined();
  });
  it('releases the second video with its story at midnight in Seoul',()=>{
    const releaseAt=Date.parse('2027-01-03T00:00:00+09:00');
    const second={...catalog.chapters[1],releaseAt,book:{id:2,youtubeId:'example0002'}};
    const edition={...catalog,chapters:[catalog.chapters[0],second]};
    expect(libraryFor(edition,releaseAt-1).books.map(b=>b.id)).toEqual([1]);
    expect(libraryFor(edition,releaseAt).books[1].youtubeId).toBe('example0002');
    expect(libraryFor(edition,Infinity).books[1].youtubeId).toBe('example0002');
  });
  it('rechecks membership even for previously requested files',async()=>{
    const auth={verifyIdToken:async()=>({uid:'reader'})};
    const db={doc:()=>({get:async()=>({data:()=>({role:'pending'})})})};
    let status=0;
    const res={setHeader(){},set statusCode(n:number){status=n},end(){}};
    for (const name of ['library',art]){
      for(const [token,code] of [['',401],['Bearer fixture',403]]){
        await serveStories('/api/storybooks/'+name,{method:'GET',headers:{authorization:token}} as never,res as never,{auth,db} as never);
        expect(status).toBe(code);
      }
    }
  });
  it('keeps media references out of the public player and only loads an iframe on demand',()=>{
    const player=readFileSync('public/storybooks/books.js','utf8');
    expect(player).not.toContain('/api/storybook-video/');
    expect(player).not.toMatch(/youtube(-nocookie)?\.com\/embed\/[a-zA-Z0-9_-]{11}/);
    expect(player.indexOf('watch.onclick')).toBeLessThan(player.indexOf('youtube-nocookie.com/embed/'));
    expect(player).toContain('player.replaceChildren()');
    expect(player.slice(player.indexOf('function route()'),player.indexOf('function goHomeWithoutChangingLink'))).not.toContain('loadEpisode(');
  });
  it('keeps slide editions immutable and tied to their original release',()=>{
    const id=slideVersion(Buffer.from('first'),1);
    expect(slideVersion(Buffer.from('first'),1)).toBe(id);
    expect(slideVersion(Buffer.from('second'),1)).not.toBe(id);
    expect(slideVersion(Buffer.from('first'),2)).not.toBe(id);
  });
});
