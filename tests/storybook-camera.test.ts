import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { expect, it, vi } from 'vitest';

it('holds the last close-up, opens back out, and freezes the visible pose for the dissolve', async () => {
  const script = readFileSync('public/storybooks/books.js','utf8');
  const src = script.slice(script.indexOf('window.createStoryDepth ='));
  const noop = () => {};
  let frame: (t:number) => void = noop;
  const poses: number[][] = [];
  const gl = new Proxy({
    getParameter: () => 4096, getShaderParameter: () => true, getProgramParameter: () => true,
    getError: () => 0, NO_ERROR: 0,
    uniform4f: (_:unknown, ...p:number[]) => poses.push(p),
  }, {get: (obj,k) => Reflect.get(obj,k) ?? noop});
  const copy = vi.fn();
  const layer = {getBoundingClientRect:()=>({width:720,height:405}),append:vi.fn()};
  const picture = {parentElement:layer,isConnected:true,naturalWidth:3840,decode:async()=>{},style:{removeProperty:noop},after:noop};
  const canvas = () => ({style:{},setAttribute:noop,addEventListener:noop,parentElement:layer,
    getContext:(kind:string)=>kind==='2d'?{drawImage:copy}:gl,remove:vi.fn()});
  const player = runInNewContext(src+'\nwindow.createStoryDepth(()=>{})',{
    window:{addEventListener:noop},document:{createElement:canvas,addEventListener:noop},
    Image:class {async decode(){}},devicePixelRatio:1,matchMedia:()=>({matches:false}),
    clearTimeout:noop,cancelAnimationFrame:noop,requestAnimationFrame:(cb:typeof frame)=>{frame=cb;},
  });
  await player.play(picture,{shot:[158,0,47,178,100,41,6],cue:{wait:0},sign:1,depth:'map',project:true});
  frame(0);
  frame(6000);
  expect(poses.at(-1)?.[2]).toBeCloseTo(1.78);
  frame(6800);
  expect(poses.at(-1)?.[2]).toBeCloseTo(1.78);
  frame(9800);
  expect(poses.at(-1)?.[2]).toBeGreaterThan(1/.94);
  expect(poses.at(-1)?.[2]).toBeLessThan(1.78);
  frame(13000);
  expect(poses.at(-1)?.[2]).toBeCloseTo(1/.94);
  expect(poses.at(-1)?.[3]).toBeCloseTo(0);
  const release=player.freeze(layer);
  player.stop();
  expect(copy).toHaveBeenCalledOnce();
  expect(layer.append).toHaveBeenCalledOnce();
  const snapshot=layer.append.mock.calls[0][0];
  expect(snapshot.remove).not.toHaveBeenCalled();
  release();
  expect(snapshot.remove).toHaveBeenCalledOnce();
});
