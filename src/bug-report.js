export const PLAYER_VERSION=typeof __DIZZY_VERSION__==='undefined'?'development':__DIZZY_VERSION__;
export const DEFAULT_REPORT_EMAIL='altsoph@gmail.com';
const clip=(value,n=800)=>Array.from(String(value??''),c=>c.length===1&&c.charCodeAt(0)>=0xd800&&c.charCodeAt(0)<=0xdfff?'\ufffd':c).slice(0,n).join('');
export function reportText(value,n=800){
  return clip(value,n).replace(/file:\/\/\/[^\s)]+/gi,'[local player]')
    .replace(/\b[A-Z]:[\\/][^\s)]+/gi,'[local path]')
    .replace(/https?:\/\/[^\s)]+/gi,raw=>{try{const u=new URL(raw);return u.origin+u.pathname;}catch{return '[URL]';}});
}
export function archiveLabel(value){
  let name=String(value??'');
  try{if(/^https?:\/\//i.test(name))name=new URL(name).pathname;}catch{}
  return reportText(name.split(/[\\/]/).at(-1),180);
}
export function buildBugReport(context,fields={}){
  const c=context;
  return `DizzyAGE Web bug report\n\nSummary\n${clip(fields.summary,140)}\n\nSteps to reproduce\n${clip(fields.steps,2400)}\n\nExpected behaviour\n${clip(fields.expected,1200)}\n\nActual behaviour\n${clip(fields.actual,1200)}\n\nTechnical details\n${[
    `Player: ${c.playerVersion??PLAYER_VERSION}`,
    `Game: ${reportText(c.gameTitle)||'(not loaded)'}`,
    `Game version: ${reportText(c.gameVersion)||'(not supplied)'}`,
    `Archive: ${archiveLabel(c.archive)||'(not selected)'}`,
    `Browser / OS: ${reportText(c.userAgent)}`,
    `Page: ${reportText(c.page)}`,
    ...(c.room?[`Room (from 0,0): ${c.room.join(', ')}`]:[]),
    ...(c.frame!==undefined?[`Game frame: ${c.frame}`]:[]),
    ...(c.audio?[`Audio: ${reportText(JSON.stringify(c.audio),1800)}`]:[]),
    ...(c.error?[`Last error: ${reportText(c.error,1800)}`]:[])
  ].join('\n')}\n\nNo game archive or saved state is attached.\n`;
}
export function emailReportURL(report,summary,email=DEFAULT_REPORT_EMAIL){
  const subject='DizzyAGE Web: '+clip(summary||'Bug report',100);
  let body=clip(report,15000),shortened=body!==report;
  const notice='\n[Shortened for email. Please attach the downloaded text report.]';
  const make=()=>`mailto:${email}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body+(shortened?notice:''))}`;
  while(make().length>7500&&body.length>200){body=clip(body,Array.from(body).length-100);shortened=true;}
  return make();
}
export function setupBugReport({getContext,onOpen,download,email=DEFAULT_REPORT_EMAIL}){
  const $=id=>document.getElementById(id),dialog=$('bug-dialog');
  let context=null,automaticActual='';
  const fields=()=>({summary:$('bug-summary').value,steps:$('bug-steps').value,expected:$('bug-expected').value,actual:$('bug-actual').value});
  const update=()=>{
    if(!context)return;
    const f=fields(),text=buildBugReport(context,f);$('bug-preview').value=text;
    $('bug-email').href=emailReportURL(text,f.summary,email);
  };
  $('report-bug').onclick=()=>{
    onOpen();context=getContext();
    if(!$('bug-actual').value||$('bug-actual').value===automaticActual){
      automaticActual=reportText(context.error,1200);$('bug-actual').value=automaticActual;
    }
    $('bug-status').textContent='';update();dialog.showModal();$('bug-summary').focus();
  };
  for(const id of ['bug-summary','bug-steps','bug-expected','bug-actual'])$(id).addEventListener('input',update);
  $('bug-close').onclick=()=>dialog.close();
  $('bug-copy').onclick=async()=>{
    try{await navigator.clipboard.writeText($('bug-preview').value);$('bug-status').textContent='Report copied.';}
    catch{$('bug-preview').focus();$('bug-preview').select();$('bug-status').textContent='Press Ctrl+C or Command+C to copy the selected report.';}
  };
  $('bug-download').onclick=()=>{download('dizzyageweb-bug-report.txt',$('bug-preview').value,'text/plain;charset=utf-8');$('bug-status').textContent='Report downloaded.';};
}
