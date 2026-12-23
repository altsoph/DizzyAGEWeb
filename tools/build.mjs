import fs from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {build} from 'esbuild';
import {socialMetadata} from './social-meta.mjs';

const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const pkg=JSON.parse(await fs.readFile(path.join(root,'package.json'),'utf8'));
const site=JSON.parse(await fs.readFile(path.join(root,'site.json'),'utf8'));
const urlArg=process.argv.indexOf('--site-url');
if(urlArg>=0&&!process.argv[urlArg+1])throw Error('--site-url requires a public URL.');
const siteUrl=urlArg>=0?process.argv[urlArg+1]:site.url;
const meta=socialMetadata(site,{url:siteUrl});
const compile=async entry=>{
  const result=await build({entryPoints:[path.join(root,'src',entry)],bundle:true,format:'iife',platform:'browser',
    target:['chrome110','firefox121','safari17'],define:{__DIZZY_VERSION__:JSON.stringify(pkg.version)},write:false,charset:'utf8',legalComments:'inline',
    minify:entry==='engine/tracker-worklet.js',logLevel:'warning'});
  return result.outputFiles[0].text;
};
const workers={};
for(const [name,entry]of Object.entries({overview:'overview-worker.js',collectibles:'collectible-worker.js',ym:'engine/ym-worker.js',tracker:'engine/tracker-worklet.js'}))workers[name]=await compile(entry);
const script=`globalThis.__DIZZY_WORKERS__=${JSON.stringify(workers)};\n${await compile('app.js')}`;
let template=(await fs.readFile(path.join(root,'index.template.html'),'utf8')).replace(/\r\n/g,'\n');
const footer=(await fs.readFile(path.join(root,'footer.fragment.html'),'utf8')).replace(/\r\n/g,'\n');
if(!template.includes('<!-- PLAYER_SCRIPT -->')||!template.includes('<!-- CREDITS_FOOTER -->')||!template.includes('<!-- SOCIAL_META -->'))throw Error('HTML template markers are missing.');
template=template.replace('<!-- SOCIAL_META -->',meta.trimStart()).replace('<!-- CREDITS_FOOTER -->',footer).replace('<!-- PLAYER_SCRIPT -->',`<script>\n${script.replace(/<\/script/gi,'<\\/script')}\n</script>`);
await fs.writeFile(path.join(root,'index.html'),template,'utf8');
const creditsPath=path.join(root,'credits.html');
let credits=(await fs.readFile(creditsPath,'utf8')).replace(/\r\n/g,'\n');
if(!credits.includes('<!-- SOCIAL_META_START -->')||!credits.includes('<!-- SOCIAL_META_END -->'))throw Error('Credits social markers are missing.');
credits=credits.replace(/<!-- SOCIAL_META_START -->[\s\S]*?<!-- SOCIAL_META_END -->/,`<!-- SOCIAL_META_START -->\n${socialMetadata(site,{url:siteUrl,page:'credits.html'})}\n  <!-- SOCIAL_META_END -->`);
await fs.writeFile(creditsPath,credits,'utf8');
if(!siteUrl)console.warn('Social metadata uses a relative image URL. Set site.json url (or --site-url) before publishing.');
console.log(`Built index.html (${(Buffer.byteLength(template)/1024/1024).toFixed(2)} MiB); three workers and one audio worklet embedded.`);
