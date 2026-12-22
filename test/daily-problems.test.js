import test from 'node:test';
import assert from 'node:assert/strict';
import {createDailyProblem} from '../public/daily-problems.js';
import {BOARD_SIZE,makeBag,validatePlacement} from '../public/game-rules.js';

function replay(problem){
  const board=problem.board.map(row=>[...row]);
  const remainingBag=[...makeBag()];
  for(const value of board.flat().filter(value=>value!==null)){
    const index=remainingBag.indexOf(value);
    assert.notEqual(index,-1,`tuile ${value} excédentaire dans le plateau initial`);
    remainingBag.splice(index,1);
  }
  assert.equal(problem.solution.length,problem.rack.length);
  assert.deepEqual(problem.solution.map(move=>move.value),problem.rack);
  for(const move of problem.solution){
    assert.ok(remainingBag.includes(move.value),`tuile ${move.value} absente du sac`);
    const result=validatePlacement({board},move.row,move.col,move.value);
    assert.equal(result.ok,true,`coup invalide: ${JSON.stringify(move)} (${result.reason})`);
    board[move.row][move.col]=move.value;
    remainingBag.splice(remainingBag.indexOf(move.value),1);
  }
}

test('le problème quotidien est déterministe, change selon la date et contient une solution complète',()=>{
  const first=createDailyProblem('2026-12-22');
  const repeat=createDailyProblem('2026-12-22');
  const next=createDailyProblem('2026-12-23');
  assert.deepEqual(first,repeat);
  assert.notDeepEqual(first,next);
  assert.equal(first.board.length,BOARD_SIZE);
  assert.equal(first.board[0].length,BOARD_SIZE);
  assert.equal(first.rack.length,7);
  assert.equal(first.prefillCount,18);
  replay(first);
  replay(next);
});

test('la date de problème est strictement validée',()=>{
  assert.throws(()=>createDailyProblem('hier'),RangeError);
  assert.throws(()=>createDailyProblem('2026-02-30'),RangeError);
});
