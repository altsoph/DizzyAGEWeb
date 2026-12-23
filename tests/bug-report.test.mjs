import test from 'node:test';
import assert from 'node:assert/strict';
import {reportText,archiveLabel,buildBugReport,emailReportURL} from '../src/bug-report.js';

test('bug report strips automatic local paths and URL credentials, queries and fragments',()=>{
  assert.equal(reportText('https://user:password@example.org/play/index.html?token=private#save'),'https://example.org/play/index.html');
  assert.equal(reportText('at file:///E:/private/index.html:12'),'at [local player]');
  assert.equal(reportText('at E:\\private\\index.html:12'),'at [local path]');
  assert.equal(archiveLabel('https://example.org/games/test.zip?key=private'),'test.zip');
  assert.equal(archiveLabel('E:\\private\\test.zip'),'test.zip');
});

test('report contains selected diagnostic fields and no injected package or state',()=>{
  const report=buildBugReport({playerVersion:'1.2.3',gameTitle:'Тест',archive:'E:\\private\\game.zip',room:[3,4],frame:99,
    audio:{context:'running'},state:{secret:'PRIVATE_STATE'},package:{secret:'PRIVATE_ARCHIVE'}},
    {summary:'No sound',steps:'Open a door',expected:'Music',actual:'Silence'});
  assert.match(report,/Player: 1.2.3/);assert.match(report,/Game: Тест/);
  assert.match(report,/Room \(from 0,0\): 3, 4/);assert.match(report,/Game frame: 99/);
  assert.match(report,/No sound/);assert.doesNotMatch(report,/PRIVATE_|E:\\|private/);
});

test('email draft preserves multilingual text, safely truncates long Unicode and cannot inject headers',()=>{
  const link=emailReportURL('Слышно музыку 🎵','Тест &bcc=someone@example.org');
  const url=new URL(link);
  assert.equal(url.pathname,'altsoph@gmail.com');
  assert.equal(url.searchParams.get('body'),'Слышно музыку 🎵');
  assert.equal(url.searchParams.get('bcc'),null);
  const long=emailReportURL('🎵Пример'.repeat(10000)+'\ud800','🎵'.repeat(140));
  assert.ok(long.length<=7500);
  assert.match(new URL(long).searchParams.get('body'),/Shortened for email/);
});
