import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {gunzipSync} from 'node:zlib';
import {YMChip} from '../src/engine/ym.js';
import {ayumiFrames} from './fixtures/ayumi-input.mjs';
import {decodeSTCAudio} from '../src/engine/stc-audio.js';
import {stcFixture} from './fixtures/stc.mjs';

const reference=JSON.parse(readFileSync(new URL('./fixtures/ayumi-native.json',import.meta.url)));
for(const fixture of reference.fixtures)test(`Ayumi matches upstream C: ${fixture.isYM?'YM':'AY'} at ${fixture.clock} Hz`,()=>{
  const expected=gunzipSync(Buffer.from(fixture.pcmGzip,'base64')),chip=new YMChip(fixture.clock,reference.sampleRate,fixture.isYM);
  let at=0,maxDelta=0;
  for(const frame of ayumiFrames()){
    for(let i=0;i<14;i++)if(i!==13||frame[i]!==255)chip.write(i,frame[i]);
    for(let i=0;i<fixture.perFrame;i++){
      const actual=chip.sample();maxDelta=Math.max(maxDelta,Math.abs(actual-expected.readInt16LE(at)));at+=2;
    }
  }
  assert.equal(at,expected.length);
  assert(maxDelta<=1,`Maximum PCM difference ${maxDelta}; tolerance is one 16-bit unit`);
});

test('reset restores the chip, all register masks and envelope retriggering',()=>{
  const chip=new YMChip(),first=ayumiFrames()[3];
  const play=()=>{first.forEach((v,r)=>chip.write(r,v));return Array.from({length:2000},()=>chip.sample());};
  const expected=play();chip.reset();assert.deepEqual(play(),expected);
  chip.write(1,255);chip.write(6,255);chip.write(8,255);chip.write(13,255);
  assert.equal(chip.reg[1],15);assert.equal(chip.reg[6],31);assert.equal(chip.reg[8],31);assert.equal(chip.reg[13],15);
  assert.throws(()=>chip.write(14,0),/register/);
  assert.throws(()=>new YMChip(0),/clock/);assert.throws(()=>new YMChip(4000000),/clock/);
});

test('short one-shot envelope agrees with the native silent fixture',()=>{
  const samples=decodeSTCAudio(stcFixture({envelope:true})).samples;
  assert.equal(samples.length,3528);assert(samples.every(x=>x===0));
});
