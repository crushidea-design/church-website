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
  for (const flags of [{wide:true},{fit:true},{}]) {
    await player.play(picture,{...flags,shot:[158,0,47,178,100,41,6],cue:{wait:0},sign:1,depth:'map',project:true,fullFrame:true});
    frame(0);
    frame(13000);
    expect(poses.at(-1)).toEqual([0,0,1,0]);
  }
});

it('anchors the watercolor signature independently of the unclipped 16:9 picture', () => {
  const js = readFileSync('public/storybooks/books.js','utf8');
  const css = readFileSync('public/storybooks/books.css','utf8');
  expect(js).toContain('fullFrame:true');
  expect(js).toContain('layer.append(stamp)');
  expect(css).not.toMatch(/clip-path:inset\(0 (?:0 12%|6%)/);
  expect(css).toContain('.picture-frame::after');
  for (const tone of ['day','night']) {
    const path = 'signature-'+tone+'.png';
    expect(css).toContain(path);
    expect(readFileSync('public/storybooks/'+path).readUInt32BE(16)).toBe(614);
  }
});

it('uses timed image transforms without a GPU depth pass for TV mirroring', async () => {
  const source = readFileSync('public/storybooks/books.js','utf8');
  const code = source.slice(source.indexOf('window.createStoryDepth ='));
  const noop = () => {};
  const gpu = vi.fn();
  const animation = {pause:vi.fn(),cancel:vi.fn()};
  const image = {parentElement:{},animate:vi.fn().mockReturnValue(animation)};
  const player=runInNewContext(code+'\nwindow.createStoryDepth(()=>{})',{
    window:{addEventListener:noop},document:{createElement:()=>({style:{},setAttribute:noop,remove:noop,addEventListener:noop,getContext:gpu}),addEventListener:noop},
    matchMedia:()=>({matches:false,addEventListener:noop}),clearTimeout:noop,cancelAnimationFrame:noop,
  });
  const opts = {shot:[370,56,0,100,50,50,11],fit:true,cue:{wait:5023},project:true,fullFrame:true,mirror:true,depth:'unused'};
  await player.play(image,opts);
  const [frames,timing]=image.animate.mock.calls[0];
  expect(timing.delay).toBe(5023);
  expect(frames[0].transform).toContain('scale(3.7)');
  expect(frames.at(-1).transform).toBe('translate(0%,0%) scale(1)');
  const release=player.freeze(image.parentElement);
  player.stop();
  expect(animation.pause).toHaveBeenCalledOnce();
  expect(animation.cancel).not.toHaveBeenCalled();
  release();
  expect(animation.cancel).toHaveBeenCalledOnce();
  await player.play(image,{...opts,shot:[158,0,47,178,100,41,6]});
  expect(image.animate.mock.calls[1][0].at(-1).transform).toBe('translate(0%,0%) scale(1)');
  player.set(false);
  await player.play(image,opts);
  expect(image.animate).toHaveBeenCalledTimes(2);
  expect(gpu).not.toHaveBeenCalled();
});
