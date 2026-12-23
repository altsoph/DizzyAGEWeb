import test from 'node:test';
import assert from 'node:assert/strict';
import {archiveURL,archiveName,downloadArchive} from '../src/remote-source.js';

const zip=new Uint8Array([0x50,0x4b,3,4,0,1,2,3]);
test('download URLs reject scripts, credentials, missing URLs and mixed content',()=>{
  for(const url of ['javascript:alert(1)','file:///a.zip','data:application/zip,a','https://user:pass@example.com/a.zip',''])assert.throws(()=>archiveURL(url));
  assert.throws(()=>archiveURL('http://example.com/a.zip','https://player.test/'));
  assert.equal(archiveURL('../a.zip#x','https://player.test/games/'),'https://player.test/a.zip');
});
test('archive names handle PHP downloads, UTF-8 headers and misleading extensions',()=>{
  assert.equal(archiveName('https://host/download.php?id=1',null,zip),'download.zip');
  assert.equal(archiveName('https://host/a.zip',"attachment; filename*=UTF-8''a%20game.zip",zip),'a game.zip');
  assert.equal(archiveName('https://host/a.pak',null,zip),'a.zip');
  assert.equal(archiveName('https://host/dl','attachment; filename="../game.zip"',zip),'game.zip');
});
test('streamed download reports progress and creates the file passed to the existing loader',async()=>{
  const updates=[];let options;
  const file=await downloadArchive('https://example.com/download.php',{fetcher:async(url,opts)=>{
    options=opts;return new Response(new ReadableStream({start(c){c.enqueue(zip.slice(0,3));c.enqueue(zip.slice(3));c.close();}}),{headers:{'Content-Length':'8','Content-Disposition':'attachment; filename="test.zip"'}});
  },onProgress:p=>updates.push(p)});
  assert.equal(file.name,'test.zip');assert.deepEqual(new Uint8Array(await file.arrayBuffer()),zip);
  assert.deepEqual(updates.at(-1),{received:8,total:8});assert.equal(options.credentials,'omit');assert.equal(options.mode,'cors');
});
test('size limits reject declared and streamed oversize data',async()=>{
  await assert.rejects(downloadArchive('https://example.com/a.zip',{maxBytes:4,fetcher:async()=>new Response(zip,{headers:{'Content-Length':'8'}})}),/exceeds/);
  await assert.rejects(downloadArchive('https://example.com/a.zip',{maxBytes:4,fetcher:async()=>new Response(zip)}),/exceeds/);
});
test('HTTP errors, HTML landing pages, empty files and CORS have actionable errors',async()=>{
  await assert.rejects(downloadArchive('https://host/a',{fetcher:async()=>new Response('',{status:404})}),/HTTP 404/);
  await assert.rejects(downloadArchive('https://host/a',{fetcher:async()=>new Response('<html>',{headers:{'Content-Type':'text/html'}})}),/web page/);
  await assert.rejects(downloadArchive('https://host/a',{fetcher:async()=>new Response('<!DOCTYPE html>')}),/HTML page/);
  await assert.rejects(downloadArchive('https://host/a',{fetcher:async()=>new Response('')}),/empty/);
  await assert.rejects(downloadArchive('https://host/a',{fetcher:async()=>{throw new TypeError('Failed to fetch');}}),/CORS.*Open game/);
});
test('cancel and timeout stop requests without yielding an archive',async()=>{
  const waiting=async(_,{signal})=>new Promise((resolve,reject)=>{
    const stop=()=>reject(new DOMException('Aborted','AbortError'));
    if(signal.aborted)stop();else signal.addEventListener('abort',stop,{once:true});
  });
  const controller=new AbortController();const loading=downloadArchive('https://host/a',{fetcher:waiting,signal:controller.signal});controller.abort();
  await assert.rejects(loading,{name:'AbortError'});
  await assert.rejects(downloadArchive('https://host/a',{fetcher:waiting,timeout:10}),/timed out/);
});
