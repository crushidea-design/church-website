import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { expect, it, vi } from 'vitest';

type Shot={id:number;lock:number;wait:number;frames:number[][]};
type Motion={
  pose:(s:Shot,t:number)=>number[];
  bands:(s:Shot)=>number[];
  atlas:(s:Shot,z:Uint8Array,w:number,h:number)=>Uint8Array;
  transforms:(weights:number[],pose:number[])=>Float32Array;
  select:(ep:number,index:number,item:{key:string})=>Shot|undefined;
};
const source=readFileSync('public/storybooks/camera-layers.js','utf8');
const motion:Motion=runInNewContext(source+'\nwindow.storyPlanes',{window:{}});
const shots:Record<number,[number,number,number,number[][]]>=runInNewContext(
  source.slice(source.indexOf('  const shots ='),source.indexOf('  function select('))+'\nshots',{});

it('only moves reviewed versions and returns every layer to the complete painting',()=>{
  expect(Object.keys(shots)).toHaveLength(63);
  expect(Object.keys(shots).map(Number).filter(i=>i<300)).toEqual([102,108,111,202,205,211,213,216,217]);
  expect(motion.select(1,1,{key:'wrong-version'})).toBeUndefined();
  for(const [n,[,lock,wait,frames]] of Object.entries(shots)){
    const shot={id:Number(n),lock,wait,frames};
    expect(wait).toBeGreaterThanOrEqual(0);
    const bands=motion.bands(shot);
    expect(bands.length).toBeLessThanOrEqual(7);
    const end=frames.at(-1)![0]/24;
    for(const t of [0,end*.3,end*.7,end,end+2]){
      const poses=motion.transforms(bands,motion.pose(shot,t));
      for(let i=0;i<poses.length;i+=3){
        const [z,x,y]=poses.slice(i,i+3);
        expect(z).toBeGreaterThanOrEqual(1);
        expect(Math.min(x,y)).toBeGreaterThanOrEqual(0);
        expect(Math.max(x,y)).toBeLessThanOrEqual(z-1+.000001);
        if(t>=end) expect([z,x,y]).toEqual([1,0,0]);
      }
    }
  }
});

it('extends clean background paint into the area hidden behind a subject',()=>{
  const shot={id:102,lock:0,wait:0,frames:[]};
  const z=Uint8Array.from([0,0,255,255,255,0,0].flatMap(d=>[d,d,d,255]));
  const mask=motion.atlas(shot,z,7,1);
  expect(mask[4*3]).toBe(255);
  const from=3+mask[4*3+1]-128;
  expect(mask[4*from]).toBe(0);
});

it('skips GPU and depth decoding during mirroring, even on formerly still pages',async()=>{
  const js=readFileSync('public/storybooks/books.js','utf8');
  const gpu=vi.fn(), animate=vi.fn(), noop=()=>{};
  const player=runInNewContext(js.slice(js.indexOf('window.createStoryDepth ='))+'\nwindow.createStoryDepth(()=>{})',{
    window:{storyPlanes:motion,addEventListener:noop},document:{createElement:()=>({setAttribute:noop,style:{},addEventListener:noop,remove:noop,getContext:gpu}),addEventListener:noop},
    matchMedia:()=>({matches:false,addEventListener:noop}),cancelAnimationFrame:noop,clearTimeout:noop,
  });
  const [,lock,wait,frames]=shots[1915];
  await player.play({animate},{review:{id:1915,lock,wait,frames},mirror:true,fullFrame:true,depth:'map',shot:[100,50,50,100,50,50,0]});
  expect(animate).toHaveBeenCalledOnce();
  expect(animate.mock.calls[0][0].at(-1).transform).toBe('translate(0%,0%) scale(1)');
  expect(gpu).not.toHaveBeenCalled();
});
