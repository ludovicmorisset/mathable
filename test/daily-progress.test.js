import test from 'node:test';
import assert from 'node:assert/strict';
import {createDailyProblem} from '../public/daily-problems.js';
import {validatePlacement} from '../public/game-rules.js';
import {validateDailyProgress} from '../server/src/daily-progress.js';

test('la progression du problème valide les coups avec les règles serveur et calcule le score autoritaire',()=>{
  const date='2026-12-23';
  const problem=createDailyProblem(date);
  const moves=problem.solution.map(({row:r,col:c,value:v})=>({r,c,v}));
  const first=moves[0];
  const partial=validateDailyProgress(date,[first]);
  assert.equal(partial.ok,true);
  assert.equal(partial.solved,false);
  assert.equal(partial.remaining,6);
  assert.ok(partial.score>0);
  assert.equal(validateDailyProgress(date,[{...first,r:99}]).error,'progression_invalide');
  assert.equal(validateDailyProgress(date,Array(8).fill(first)).error,'progression_invalide');
  const solved=validateDailyProgress(date,moves);
  assert.equal(solved.ok,true);
  assert.equal(solved.solved,true);
  assert.equal(solved.remaining,0);
  const board=problem.board.map(row=>[...row]);
  let expectedScore=0;
  for(const move of moves){
    const result=validatePlacement({board},move.r,move.c,move.v);
    expectedScore+=result.points;
    board[move.r][move.c]=move.v;
  }
  assert.equal(solved.score,expectedScore);
});
