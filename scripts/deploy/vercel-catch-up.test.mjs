import test from 'node:test';
import assert from 'node:assert/strict';
import { COOLDOWN_MS, classify, selectBaselineId, assertProject, assertCi, assertReceipt, deploymentSha, request, loadConfig } from './vercel-catch-up.mjs';
const A = 'a'.repeat(40), B = 'b'.repeat(40), now = 1_800_000_000_000;
const config = { projectId: 'prj_test', teamId: 'team_test', repoId: 17, rootDirectory: 'site' };
const baseline = { projectId: 'prj_test', target: 'production', readyState: 'READY', created: now - COOLDOWN_MS - 1, gitSource: { sha: A }, url: 'test.vercel.app' };
const old = { projectId: config.projectId, target: 'production', readyState: 'READY', created: now - COOLDOWN_MS - 1 };
const decide = extra => classify({ deployments: [old], baseline, target: B, now, projectId: config.projectId, changed: () => true, ...extra });
const project = { id: 'prj_test', accountId: 'team_test', rootDirectory: 'site', gitProviderOptions: { createDeployments: 'disabled' }, link: { type: 'github', repoId: 17, productionBranch: 'main' } };
test('latest main drains after 3h without another merge', () => assert.equal(decide().deploy, true));
test('skip inside cooldown and allow exactly at boundary', () => {
 assert.equal(decide({ deployments: [{ ...old, created: now - COOLDOWN_MS + 1 }] }).deploy, false);
 assert.equal(decide({ deployments: [{ ...old, created: now - COOLDOWN_MS }] }).deploy, true);
});
test('failed/canceled attempts still consume cooldown', () => {
 for (const state of ['ERROR','CANCELED']) assert.equal(decide({ deployments: [old, { ...old, readyState: state, created: now - 1 }] }).deploy, false);
});
test('inflight production always prevents duplicate deployment', () => {
 for (const state of ['QUEUED','BUILDING','INITIALIZING']) assert.equal(decide({ deployments: [{ ...old, readyState: state }] }).deploy, false);
});
test('compare changes against deployed SHA, not last incoming commit', () => {
 let compared;
 assert.equal(decide({ changed: (from, to) => { compared = [from,to]; return true; } }).deploy, true);
 assert.deepEqual(compared, [A,B]);
 assert.equal(decide({ changed: () => false }).deploy, false);
});
test('already deployed main noops', () => assert.equal(decide({ target: A }).deploy, false));
test('unknown history, timestamp, baseline or metadata fails closed', () => {
 for (const d of [{...old,readyState:'UNKNOWN'},{...old,created:now+1},{...old,created:'123'},{...old,target:'preview'}]) assert.throws(() => decide({deployments:[d]}));
 assert.throws(() => decide({baseline:{...baseline,readyState:'ERROR'}}));
 assert.throws(() => decide({baseline:{...baseline,gitSource:{}}}));
 assert.throws(() => deploymentSha({...baseline,meta:{fleetCommitSha:B}}));
});
test('baseline selection falls back past attempts that never served to the newest READY deployment', () => {
 const readyOld = { id: 'dpl_old', readyState: 'READY', created: now - 2000 };
 const readyNew = { id: 'dpl_new', readyState: 'READY', created: now - 1000 };
 for (const state of ['CANCELED','ERROR','BLOCKED','BUILDING']) {
  assert.equal(selectBaselineId({ targetDeployment: { id: 'dpl_attempt', readyState: state }, deployments: [readyNew, readyOld] }), 'dpl_new');
 }
 assert.equal(selectBaselineId({ targetDeployment: { id: 'dpl_old', readyState: 'READY' }, deployments: [readyNew, readyOld] }), 'dpl_old');
 assert.equal(selectBaselineId({ targetDeployment: { id: 'dpl_attempt', readyState: 'CANCELED' }, deployments: [{ id: 'dpl_x', readyState: 'ERROR', created: now }] }), null);
 assert.equal(selectBaselineId({ targetDeployment: null, deployments: [readyOld] }), 'dpl_old');
});
test('binding checks stable repo ID and preserves root', () => {
 assert.doesNotThrow(() => assertProject(project,config));
 assert.doesNotThrow(() => assertProject({...project,link:{...project.link,org:'old-owner'}},config));
 for (const p of [{...project,id:'wrong'},{...project,accountId:'wrong'},{...project,rootDirectory:''},{...project,gitProviderOptions:{createDeployments:'enabled'}},{...project,link:{...project.link,repoId:18}},{...project,link:{...project.link,productionBranch:'dev'}}]) assert.throws(() => assertProject(p,config));
});
test('CI requires latest exact main successful trusted event', () => {
 const good = {id:1,name:'CI',head_sha:B,head_branch:'main',event:'push',status:'completed',conclusion:'success'};
 assert.doesNotThrow(() => assertCi([good],['CI'],B));
 for (const change of [{head_sha:A},{event:'pull_request'},{status:'in_progress'},{conclusion:'failure'},{conclusion:'skipped'}]) assert.throws(() => assertCi([{...good,...change}],['CI'],B));
 assert.throws(() => assertCi([good,{...good,id:2,conclusion:'failure'}],['CI'],B));
 assert.throws(() => assertCi([good],['CI','Site CI'],B));
});
test('receipt verifies project/target/sha/READY/url, not CLI exit code', () => {
 assert.equal(assertReceipt(baseline,config,A),'https://test.vercel.app');
 for (const d of [{...baseline,projectId:'wrong'},{...baseline,target:'preview'},{...baseline,readyState:'BUILDING'},{...baseline,url:'test.vercel.app.evil.test'},{...baseline,gitSource:{sha:B}}]) assert.throws(() => assertReceipt(d,config,A));
});
test('provider errors fail closed without echoing body or credentials',async () => {
 await assert.rejects(request('https://test.invalid','fixture',async()=>({ok:false,status:403})),/HTTP 403/);
 assert.deepEqual(await request('https://test.invalid','fixture',async()=>({ok:true,json:async()=>({ok:true})})),{ok:true});
});

test('validate all rows even after an active entry, including project and baseline time', () => {
 assert.throws(() => decide({ deployments: [{...old,readyState:'BUILDING'}, {...old,projectId:'wrong'}] }));
 assert.throws(() => decide({ deployments: [] }));
 assert.throws(() => decide({ baseline: {...baseline,created: undefined} }));
 assert.equal(decide({ baseline: {...baseline,created: now-1} }).deploy,false);
 assert.throws(() => assertCi([],[],B));
});

// Exercise the real entrypoint with a temporary git repo and deterministic GETs.
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync, copyFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { execFileSync, spawnSync } from 'node:child_process';
test('entrypoint reconciles skipped site changes behind docs, rechecks and verifies receipt', () => {
 const dir = mkdtempSync(join(tmpdir(),'vercel-catch-up-'));
 const runGit = (...args) => execFileSync('git',args,{cwd:dir,encoding:'utf8'}).trim();
 try {
  mkdirSync(join(dir,'scripts/deploy'),{recursive:true});
  mkdirSync(join(dir,'site'));
  copyFileSync(new URL('./vercel-catch-up.mjs',import.meta.url),join(dir,'scripts/deploy/vercel-catch-up.mjs'));
  writeFileSync(join(dir,'scripts/deploy/vercel-config.json'),JSON.stringify({...config,repository:'owner/repo',ciWorkflows:['CI'],watch:['site/**']}));
  runGit('init','-q');runGit('config','user.email','test@localhost');runGit('config','user.name','Fixture');
  writeFileSync(join(dir,'site/index.html'),'old');runGit('add','.');runGit('commit','-qm','baseline');const first=runGit('rev-parse','HEAD');
  writeFileSync(join(dir,'site/index.html'),'new');runGit('add','.');runGit('commit','-qm','site change skipped inside window');
  writeFileSync(join(dir,'README.md'),'docs');runGit('add','.');runGit('commit','-qm','later docs');const latest=runGit('rev-parse','HEAD');
  const fixture={project:{...project,targets:{production:{id:'dpl_fixture'}}},baseline:{...baseline,gitSource:{sha:first},created:Date.now()-COOLDOWN_MS-60_000},history:{deployments:[{...old,id:'dpl_fixture',created:Date.now()-COOLDOWN_MS-60_000}],pagination:{}},head:latest,ci:{total_count:1,workflow_runs:[{id:1,name:'CI',head_sha:latest,head_branch:'main',event:'push',status:'completed',conclusion:'success'}]}};
  const fixtureFile=join(dir,'fixture.json');const output=join(dir,'output');const receipt=join(dir,'receipt.json');
  writeFileSync(receipt,JSON.stringify({status:'ok',deployment:{id:'dpl_fixture'}}));
  writeFileSync(join(dir,'mock.mjs'),`import {readFileSync} from 'node:fs';const f=JSON.parse(readFileSync(process.env.FIXTURE));globalThis.fetch=async(url,options)=>{if(options.method && options.method!=='GET')throw new Error('write forbidden');const u=new URL(url);let body;if(u.pathname.endsWith('/git/ref/heads/main'))body={object:{sha:f.head}};else if(u.pathname.endsWith('/actions/runs'))body=f.ci;else if(u.pathname.startsWith('/v9/projects/'))body=f.project;else if(u.pathname.startsWith('/v13/deployments/'))body=f.baseline;else if(u.pathname==='/v7/deployments')body=f.history;else throw new Error('unexpected URL');return {ok:true,json:async()=>body}};`);
  const execute=(...args)=>{writeFileSync(fixtureFile,JSON.stringify(fixture));writeFileSync(output,'');return spawnSync(process.execPath,['--import',join(dir,'mock.mjs'),'scripts/deploy/vercel-catch-up.mjs',...args],{cwd:dir,encoding:'utf8',env:{...process.env,GITHUB_REPOSITORY:'owner/repo',GH_TOKEN:'fixture',VERCEL_TOKEN:'fixture',FIXTURE:fixtureFile,GITHUB_OUTPUT:output}});};
  let result=execute('prepare');assert.equal(result.status,0,result.stderr);assert.equal(readFileSync(output,'utf8'),'deploy=true\n');
  fixture.head=A;result=execute();assert.equal(result.status,0,result.stderr);assert.equal(readFileSync(output,'utf8'),'deploy=false\n');fixture.head=latest;
  fixture.ci.workflow_runs[0].conclusion='failure';result=execute();assert.equal(result.status,1);assert.match(result.stderr,/Exact-main CI/);fixture.ci.workflow_runs[0].conclusion='success';
  fixture.history.pagination.next=1;fixture.history.deployments[0].created=Date.now()-1;result=execute();assert.equal(result.status,1);assert.match(result.stderr,/history truncated/);fixture.history.pagination={};
  fixture.history.deployments[0].created=Date.now()-COOLDOWN_MS-60_000;fixture.project.targets.production.id='dpl_attempt';result=execute('prepare');assert.equal(result.status,0,result.stderr);assert.equal(readFileSync(output,'utf8'),'deploy=true\n');fixture.project.targets.production.id='dpl_fixture';
  fixture.baseline.gitSource.sha=latest;result=execute('receipt',receipt);assert.equal(result.status,0,result.stderr);assert.match(result.stdout,/https:\/\/test.vercel.app/);
  fixture.project.targets.production.id='dpl_other';result=execute('receipt',receipt);assert.equal(result.status,1);assert.match(result.stderr,/current production target/);
 } finally { rmSync(dir,{recursive:true,force:true}); }
});

test('the identifiers come from the environment when the committed file omits them', () => {
  const saved = { ...process.env };
  const dir = mkdtempSync(join(tmpdir(), 'vercel-config-'));
  const file = join(dir, 'config.json');
  try {
    writeFileSync(file, JSON.stringify({ repository: 'org/repo', rootDirectory: 'start' }));
    process.env.VERCEL_ORG_ID = 'team_env';
    process.env.VERCEL_PROJECT_ID = 'prj_env';
    process.env.VERCEL_REPO_ID = '42';
    const loaded = loadConfig(file);
    assert.equal(loaded.teamId, 'team_env');
    assert.equal(loaded.projectId, 'prj_env');
    assert.equal(loaded.repoId, '42');
    assert.equal(loaded.repository, 'org/repo');
  } finally {
    for (const key of ['VERCEL_ORG_ID', 'VERCEL_PROJECT_ID', 'VERCEL_REPO_ID']) {
      if (saved[key] === undefined) delete process.env[key];
      else process.env[key] = saved[key];
    }
    rmSync(dir, { recursive: true, force: true });
  }
});

test('a committed identifier wins over the environment', () => {
  const saved = { ...process.env };
  const dir = mkdtempSync(join(tmpdir(), 'vercel-config-'));
  const file = join(dir, 'config.json');
  try {
    writeFileSync(file, JSON.stringify({ repository: 'org/repo', teamId: 'team_file', projectId: 'prj_file', repoId: 7 }));
    process.env.VERCEL_ORG_ID = 'team_env';
    process.env.VERCEL_PROJECT_ID = 'prj_env';
    const loaded = loadConfig(file);
    assert.equal(loaded.teamId, 'team_file');
    assert.equal(loaded.projectId, 'prj_file');
    assert.equal(loaded.repoId, 7);
  } finally {
    for (const key of ['VERCEL_ORG_ID', 'VERCEL_PROJECT_ID', 'VERCEL_REPO_ID']) {
      if (saved[key] === undefined) delete process.env[key];
      else process.env[key] = saved[key];
    }
    rmSync(dir, { recursive: true, force: true });
  }
});
