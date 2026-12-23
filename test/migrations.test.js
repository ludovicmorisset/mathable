import test from 'node:test';
import assert from 'node:assert/strict';
import {runMigrations} from '../server/src/migrations.js';

function migrationPool(){
  const applied=new Set();
  const statements=[];
  const pool={
    async connect(){return {query:async(sql,params=[])=>{
      statements.push(sql);
      if(sql.startsWith('SELECT 1 FROM schema_migrations'))return {rowCount:applied.has(params[0])?1:0,rows:[]};
      if(sql.startsWith('INSERT INTO schema_migrations')){applied.add(params[0]);return {rowCount:1,rows:[]}}
      return {rowCount:0,rows:[]};
    },release(){}}},
    async query(sql){statements.push(sql);return {rowCount:0,rows:[]}}
  };
  return {pool,applied,statements};
}

test('les migrations sont enregistrées et ignorées au redémarrage',async()=>{
  const {pool,applied,statements}=migrationPool();
  await runMigrations(pool);
  assert.deepEqual([...applied].sort(),['001_init.sql','002_query_indexes.sql','003_shared_auth_attempts.sql','004_shared_ip_rate_limits.sql','005_daily_problem_progress.sql']);
  const statementCount=statements.length;
  await runMigrations(pool);
  assert.equal(statements.length,statementCount+18);
  assert.equal(statements.some(sql=>sql.includes('CREATE INDEX IF NOT EXISTS game_players_user_id_idx')),true);
  assert.equal(statements.some(sql=>sql.includes('CREATE TABLE IF NOT EXISTS daily_problem_progress')),true);
});
