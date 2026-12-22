import test from 'node:test';
import assert from 'node:assert/strict';
import {pageAliases,registerPageRoutes} from '../server/src/pages.js';

test('les routes françaises servent la page quotidienne et préservent les URL historiques',()=>{
  assert.equal(pageAliases['/problemes'],'daily.html');
  assert.equal(pageAliases['/probleme'],'daily.html');
  assert.equal(pageAliases['/solo'],'game.html');
  assert.equal(pageAliases['/duel'],'account.html');
  assert.equal(pageAliases['/problemes.html'],'daily.html');
  const routes=new Map();
  registerPageRoutes({get:(route,handler)=>routes.set(route,handler)},'/app/public');
  assert.equal(routes.has('/problemes'),true);
  assert.equal(routes.has('/probleme'),true);
  assert.equal(routes.has('/partie/:code'),true);
  const result={sendFile(file){this.file=file}};
  routes.get('/problemes')({},result);
  assert.equal(result.file,'/app/public/daily.html');
  routes.get('/partie/:code')({},result);
  assert.equal(result.file,'/app/public/online.html');
});
