// Compare the JS adapter with a separately compiled, unmodified Ayumi C core.
// Build the executable using tools/ayumi-reference.c, then run:
// node tools/check-ayumi-native.mjs /path/to/ayumi-reference [--write-fixture]
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import {execFileSync} from 'node:child_process';
import {gzipSync} from 'node:zlib';
import {YMChip} from '../src/engine/ym.js';
import {ayumiFrames} from '../tests/fixtures/ayumi-input.mjs';

if(!process.argv[2])throw Error('Provide the compiled Ayumi reference executable.');
const executable=path.resolve(process.argv[2]);
const scratch=fs.mkdtempSync(path.join(os.tmpdir(),'dizzyage-ayumi-'));
const inputPath=path.join(scratch,'input.bin'),outputPath=path.join(scratch,'output.bin');
const frames=ayumiFrames(),sampleRate=44100,perFrame=441,fixtures=[],results=[];
try{
  for(const clock of [1000000,1773400,2000000])for(const isYM of [false,true]){
    const input=Buffer.alloc(16+frames.length*14);
    [clock,sampleRate,frames.length,perFrame].forEach((value,i)=>input.writeUInt32LE(value,4*i));
    frames.forEach((frame,i)=>input.set(frame,16+14*i));fs.writeFileSync(inputPath,input);
    execFileSync(executable,[inputPath,outputPath,isYM?'1':'0']);
    const expected=fs.readFileSync(outputPath),chip=new YMChip(clock,sampleRate,isYM);
    let at=0,maxDelta=0;
    for(const frame of frames){
      frame.forEach((value,reg)=>{if(reg!==13||value!==255)chip.write(reg,value);});
      for(let i=0;i<perFrame;i++){maxDelta=Math.max(maxDelta,Math.abs(chip.sample()-expected.readInt16LE(at)));at+=2;}
    }
    if(at!==expected.length||maxDelta>1)throw Error(`Native comparison failed: ${clock}, ${isYM}, delta ${maxDelta}`);
    results.push({clock,isYM,samples:at/2,maxDelta});
    fixtures.push({clock,isYM,perFrame,pcmGzip:gzipSync(expected).toString('base64')});
  }
  if(process.argv.includes('--write-fixture'))fs.writeFileSync(new URL('../tests/fixtures/ayumi-native.json',import.meta.url),
    JSON.stringify({reference:'true-grue/ayumi@07c08b4874c359169e4a028edf73f046d8b763e2',sampleRate,fixtures}));
  console.log(JSON.stringify({reference:'Ayumi C',results},null,2));
}finally{
  // Only the two exact files and our newly-created empty directory are removed.
  for(const file of [inputPath,outputPath])if(fs.existsSync(file))fs.unlinkSync(file);
  fs.rmdirSync(scratch);
}
