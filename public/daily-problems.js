import {BOARD_SIZE,makeBag,newState,starters,validatePlacement} from './game-rules.js';

const PREFILL_TILES=18;
const RACK_SIZE=7;
const BOARD_PADDING=4;
const MAX_ATTEMPTS=128;

function seededRandom(seed){
  let value=seed>>>0;
  return ()=>{
    value+=0x6D2B79F5;
    let mixed=value;
    mixed=Math.imul(mixed^mixed>>>15,mixed|1);
    mixed^=mixed+Math.imul(mixed^mixed>>>7,mixed|61);
    return ((mixed^mixed>>>14)>>>0)/4294967296;
  };
}

function daySeed(date){
  let hash=2166136261;
  for(const character of `mathable-daily-v1:${date}`)hash=Math.imul(hash^character.charCodeAt(0),16777619);
  return hash>>>0;
}

function findMoves(board,bag){
  const uniqueValues=[...new Set(bag)];
  const moves=[];
  const state={board};
  for(let row=0;row<BOARD_SIZE;row++)for(let col=0;col<BOARD_SIZE;col++){
    if(board[row][col]!==null)continue;
    for(const value of uniqueValues)if(validatePlacement(state,row,col,value).ok)moves.push({row,col,value});
  }
  return moves;
}

function buildAttempt(date,attempt){
  const random=seededRandom((daySeed(date)+Math.imul(attempt,0x9E3779B9))>>>0);
  const state=newState();
  const bag=[...makeBag()];
  for(const [, , value] of starters)bag.splice(bag.indexOf(value),1);
  const board=state.board.map(row=>[...row]);
  const prefill=[];
  for(let index=0;index<PREFILL_TILES;index++){
    const moves=findMoves(board,bag).filter(move=>move.row>=BOARD_PADDING&&move.row<BOARD_SIZE-BOARD_PADDING&&move.col>=BOARD_PADDING&&move.col<BOARD_SIZE-BOARD_PADDING);
    if(!moves.length)return null;
    const move=moves[Math.floor(random()*moves.length)];
    board[move.row][move.col]=move.value;
    bag.splice(bag.indexOf(move.value),1);
    prefill.push(move);
  }
  const rack=[];
  const solution=[];
  for(let index=0;index<RACK_SIZE;index++){
    const moves=findMoves(board,bag);
    if(!moves.length)return null;
    const move=moves[Math.floor(random()*moves.length)];
    rack.push(move.value);
    solution.push(move);
    board[move.row][move.col]=move.value;
    bag.splice(bag.indexOf(move.value),1);
  }
  const initialBoard=state.board.map(row=>[...row]);
  for(const move of prefill)initialBoard[move.row][move.col]=move.value;
  return {date,board:initialBoard,rack,solution,prefillCount:PREFILL_TILES};
}

export function createDailyProblem(date=new Date().toISOString().slice(0,10)){
  if(!/^\d{4}-\d{2}-\d{2}$/.test(date)||Number.isNaN(Date.parse(`${date}T00:00:00Z`))||new Date(`${date}T00:00:00Z`).toISOString().slice(0,10)!==date)throw new RangeError('Date de problème invalide');
  for(let attempt=0;attempt<MAX_ATTEMPTS;attempt++){
    const problem=buildAttempt(date,attempt);
    if(problem)return problem;
  }
  throw new Error(`Impossible de générer un problème valide pour ${date}`);
}
