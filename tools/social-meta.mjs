const escape=value=>String(value).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));

export function socialMetadata(site,{url=site.url,page=''}={}){
  let base=null;
  if(url){
    base=new URL(url);
    if(!['https:','http:'].includes(base.protocol)||base.username||base.password||base.search||base.hash)throw Error('Use a public HTTP(S) page URL without credentials, query or fragment.');
    if(!base.pathname.endsWith('/')&&!base.pathname.endsWith('.html'))base.pathname+='/';
  }
  if(!/^[a-zA-Z0-9_/-]+\.png$/.test(site.image)||site.image.includes('..'))throw Error('Social image must be a local PNG path.');
  const image=base?new URL(site.image,base).href:site.image;
  const canonical=base?(page?new URL(page,base).href:base.href):null;
  const title=page?`Credits — ${site.title}`:site.title;
  const rows=[];
  const meta=(key,value,type='property')=>rows.push(`  <meta ${type}="${escape(key)}" content="${escape(value)}">`);
  meta('description',site.description,'name');
  meta('author','altsoph','name');
  if(canonical)rows.push(`  <link rel="canonical" href="${escape(canonical)}">`);
  meta('og:type','website');meta('og:site_name',site.title);meta('og:locale','en_US');
  meta('og:title',title);meta('og:description',site.description);
  if(canonical)meta('og:url',canonical);
  meta('og:image',image);
  if(image.startsWith('https:'))meta('og:image:secure_url',image);
  meta('og:image:type','image/png');meta('og:image:width','1200');meta('og:image:height','630');meta('og:image:alt',site.imageAlt);
  meta('twitter:card','summary_large_image','name');meta('twitter:title',title,'name');
  meta('twitter:description',site.description,'name');meta('twitter:image',image,'name');meta('twitter:image:alt',site.imageAlt,'name');
  meta('twitter:site',site.twitterCreator,'name');meta('twitter:creator',site.twitterCreator,'name');
  return rows.join('\n');
}
