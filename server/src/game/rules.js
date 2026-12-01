export {BOARD_SIZE,starters,x3,x2,ops,makeBag,special,validEquations,newState,validatePlacement} from '../../../public/game-rules.js';
import {validatePlacement} from '../../../public/game-rules.js';

export function applyPlacement(state,player,row,col,value){
  const placement=validatePlacement(state,row,col,value);
  if(!placement.ok)return placement;
  const emptiedHand=state.hands[player].length===1;
  state.board[row][col]=value;
  state.scores[player]+=placement.points;
  state.hands[player].splice(state.hands[player].indexOf(value),1);
  if(placement.draw&&state.bag.length)state.hands[player].push(state.bag.pop());
  return {...placement,emptiedHand};
}
