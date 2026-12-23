import {createDailyProblem} from '../../public/daily-problems.js';
import {validatePlacement} from './game/rules.js';

export function validateDailyProgress(date,moves){
  if(!Array.isArray(moves)||moves.length>7)return {ok:false,error:'progression_invalide'};
  let problem;
  try{problem=createDailyProblem(date)}catch{return {ok:false,error:'date_invalide'}}
  const board=problem.board.map(row=>[...row]);
  const rack=[...problem.rack];
  const accepted=[];
  let score=0;
  for(const move of moves){
    if(!move||!Number.isInteger(move.r)||!Number.isInteger(move.c)||!Number.isInteger(move.v))return {ok:false,error:'progression_invalide'};
    const rackIndex=rack.indexOf(move.v);
    if(rackIndex<0)return {ok:false,error:'progression_invalide'};
    const result=validatePlacement({board},move.r,move.c,move.v);
    if(!result.ok)return {ok:false,error:'progression_invalide'};
    board[move.r][move.c]=move.v;
    rack.splice(rackIndex,1);
    score+=result.points;
    accepted.push({r:move.r,c:move.c,v:move.v});
  }
  return {ok:true,moves:accepted,score,solved:rack.length===0,remaining:rack.length};
}
