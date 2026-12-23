import test from 'node:test';
import assert from 'node:assert/strict';
import {createDailyPageGuard,pageAliases,registerPageRoutes} from '../server/src/pages.js';

test('les routes françaises servent la page quotidienne et préservent les URL historiques',async()=>{
  assert.equal(pageAliases['/problemes'],'daily.html');
  assert.equal(pageAliases['/probleme'],'daily.html');
  assert.equal(pageAliases['/solo'],'game.html');
  assert.equal(pageAliases['/duel'],'account.html');
  assert.equal(pageAliases['/problemes.html'],'daily.html');
  const routes=new Map();
  let middleware;
  registerPageRoutes({use(handler){middleware=handler},get:(route,handler)=>routes.set(route,handler)},'/app/public',{resolveSession:async()=>({id:'u'}),sessionId:()=>null});
  assert.equal(typeof middleware,'function');
  assert.equal(routes.has('/problemes'),true);
  assert.equal(routes.has('/probleme'),true);
  assert.equal(routes.has('/partie/:code'),true);
  const guarded=[];
  await middleware({path:'/problemes.css',method:'GET'}, {redirect(code,url){guarded.push([code,url])}},()=>guarded.push('passed'));
  assert.equal(guarded.at(-1),'passed');
  const blocked=[];
  const unauthenticated=createDailyPageGuard({resolveSession:async()=>null,sessionId:()=>null});
  await unauthenticated({path:'/daily.js',method:'GET',url:'/daily.js'}, {redirect(code,url){blocked.push([code,url])}},()=>blocked.push('passed'));
  assert.equal(blocked.at(-1)[0],302);
  for(const path of ['/api/problems/progress','/daily%2ejs','/daily%252ejs']){
    let passed=false;
    await middleware({path,method:'GET'}, {redirect(){assert.fail(`${path} should not redirect`)}},()=>{passed=true});
    assert.equal(passed,true);
  }
  const result={sendFile(file){this.file=file}};
  routes.get('/problemes')({},result);
  assert.equal(result.file,'/app/public/daily.html');
  routes.get('/partie/:code')({},result);
  assert.equal(result.file,'/app/public/online.html');
});

test('la page problèmes et ses anciens alias exigent une session, avec retour après connexion',async()=>{
  let redirect='';let passed=false;
  const guard=createDailyPageGuard({resolveSession:async()=>null,sessionId:()=>null});
  await guard({path:'/problemes',originalUrl:'/problemes?date=2026-12-22',url:'/problemes?date=2026-12-22',method:'GET'}, {redirect(status,url){redirect=url}},()=>{passed=true});
  assert.equal(passed,false);
  assert.equal(redirect,'/duel?intent=problemes&retour=%2Fproblemes%3Fdate%3D2026-12-22');
  let dailyRedirect='';
  await guard({path:'/daily.html',originalUrl:'/daily.html',method:'GET'}, {redirect(status,url){dailyRedirect=url}},()=>{});
  assert.equal(dailyRedirect,'/duel?intent=problemes&retour=%2Fdaily.html');
  let status=0,body;
  await createDailyPageGuard({})({path:'/daily.html',method:'GET'}, {status(code){status=code;return this},send(value){body=value}},()=>{});
  assert.equal(status,503);
  assert.equal(body,'Authentification des problèmes indisponible.');
});
