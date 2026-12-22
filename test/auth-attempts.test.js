import test from 'node:test';
import assert from 'node:assert/strict';
import {createAuthAttemptStore,createPostgresRateLimitStore} from '../server/src/auth-attempts.js';

function attemptStorePool(){
  const rows=new Map();
  const queries=[];
  return {
    rows,
    queries,
    async query(sql,params=[]){
      queries.push({sql,params});
      if(sql.startsWith('INSERT INTO auth_attempts')){
        const [key,windowMs]=params;
        const row=rows.get(key);
        if(!row||row.expiresAt<=Date.now())rows.set(key,{attempts:1,expiresAt:Date.now()+windowMs});
        else row.attempts++;
        return {rows:[{attempts:rows.get(key).attempts}],rowCount:1};
      }
      if(sql.startsWith('DELETE FROM auth_attempts WHERE attempt_key')){
        rows.delete(params[0]);
        return {rows:[],rowCount:1};
      }
      if(sql.startsWith('DELETE FROM auth_attempts WHERE expires_at')){
        for(const [key,row] of rows)if(row.expiresAt<=Date.now())rows.delete(key);
        return {rows:[],rowCount:0};
      }
      throw new Error(`Unexpected query: ${sql}`);
    }
  };
}

test('des requêtes concurrentes ne perdent aucune tentative',async()=>{
  const pool=attemptStorePool();
  const store=createAuthAttemptStore(pool,{windowMs:60000});
  const attempts=await Promise.all(Array.from({length:20},()=>store.increment('login','parallel@example.com')));
  assert.equal(Math.max(...attempts),20);
  assert.equal(pool.rows.values().next().value.attempts,20);
});

test('les tentatives sont atomiques, hachées et isolées par namespace',async()=>{
  const pool=attemptStorePool();
  const store=createAuthAttemptStore(pool,{windowMs:60000});
  assert.equal(await store.increment('login',' User@Example.com '),1);
  assert.equal(await store.increment('login','user@example.com'),2);
  assert.equal(await store.increment('verify','user@example.com'),1);
  assert.equal(pool.rows.size,2);
  assert.doesNotMatch(JSON.stringify(pool.queries),/user@example\.com/);
  assert.match(pool.queries[0].sql,/ON CONFLICT\(attempt_key\) DO UPDATE/);
});

test('une tentative réussie peut remettre son compteur à zéro',async()=>{
  const pool=attemptStorePool();
  const store=createAuthAttemptStore(pool);
  await store.increment('login','player@example.com');
  await store.reset('login','player@example.com');
  assert.equal(await store.increment('login','player@example.com'),1);
  assert.equal(pool.rows.size,1);
});

test('le limiteur IP utilise un compteur PostgreSQL atomique et une clé hachée par namespace',async()=>{
  const queries=[];
  const pool={async query(sql,params){queries.push({sql,params});return {rows:[{hits:2,reset_at:new Date()}],rowCount:1}}};
  const store=createPostgresRateLimitStore(pool,{windowMs:60000,namespace:'login'});
  const result=await store.increment('192.0.2.1');
  assert.equal(result.totalHits,2);
  assert.equal(store.windowMs,60000);
  assert.match(queries[0].sql,/ON CONFLICT\(rate_key\) DO UPDATE/);
  assert.doesNotMatch(JSON.stringify(queries),/192\.0\.2\.1/);
  await store.decrement('192.0.2.1');
  await store.resetKey('192.0.2.1');
  assert.match(queries[1].sql,/GREATEST/);
  assert.match(queries[2].sql,/DELETE FROM ip_rate_limits/);
});

test('le nettoyage enlève les compteurs expirés',async()=>{
  const pool=attemptStorePool();
  const store=createAuthAttemptStore(pool,{windowMs:1});
  await store.increment('login','player@example.com');
  await new Promise(resolve=>setTimeout(resolve,5));
  await store.cleanup();
  assert.equal(pool.rows.size,0);
});
