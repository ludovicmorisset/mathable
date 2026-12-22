import {BOARD_SIZE,special,starters,validatePlacement} from './game-rules.js';
import {createDailyProblem} from './daily-problems.js';

const $=id=>document.getElementById(id);
const params=new URLSearchParams(location.search);
const requestedDate=params.get('date');
const today=new Date().toISOString().slice(0,10);
const parsedRequestedDate=requestedDate&&/^\d{4}-\d{2}-\d{2}$/.test(requestedDate)?new Date(`${requestedDate}T00:00:00Z`):null;
const date=parsedRequestedDate&&!Number.isNaN(parsedRequestedDate.getTime())&&parsedRequestedDate.toISOString().slice(0,10)===requestedDate?requestedDate:today;
const problem=createDailyProblem(date);
const originalBoard=problem.board.map(row=>[...row]);
const initialRack=[...problem.rack];
let board=problem.board.map(row=>[...row]);
let rack=[...problem.rack];
let score=0;
let selected=null;
let focusCell={row:6,col:8};
let solved=false;
const boardElement=$('dailyBoard');
const dateLabel=new Intl.DateTimeFormat('fr-FR',{day:'numeric',month:'long',year:'numeric',timeZone:'UTC'}).format(new Date(`${date}T00:00:00Z`));
$('problemDate').textContent=dateLabel;
$('problemNumber').textContent=date===today?'Le défi d’aujourd’hui':'Défi du '+dateLabel;

function randomId(dateString){let hash=2166136261;for(const char of dateString)hash=Math.imul(hash^char.charCodeAt(0),16777619);return (hash>>>0).toString(36).toUpperCase().padStart(7,'0').slice(-7)}
function updateStatus(text,isError=false){$('dailyStatus').textContent=text;$('dailyStatus').classList.toggle('error',isError)}
function render(){
  renderRack();renderBoard();
  $('progressLabel').textContent=`${rack.length} tuile${rack.length===1?'':'s'} restante${rack.length===1?'':'s'}`;
  $('dailyScore').textContent=score;
}
function renderRack(){
  const rackElement=$('dailyRack');rackElement.replaceChildren();
  rack.forEach((value,index)=>{
    const tile=document.createElement('button');tile.type='button';tile.className='hand-tile';tile.textContent=value;
    tile.classList.toggle('selected',selected===index);tile.setAttribute('aria-label',`Tuile ${value}${selected===index?', sélectionnée':''}`);
    tile.onclick=()=>{selected=selected===index?null:index;updateStatus(selected===null?'Choisissez une tuile puis une case vide.':`Tuile ${value} sélectionnée. Choisissez une case vide.`);render();if(selected!==null)$('dailyRack').querySelectorAll('button')[selected]?.focus()};
    rackElement.append(tile);
  });
  if(!rack.length)rackElement.textContent='Toutes les tuiles sont posées.';
}
function renderBoard(){
  const restoreFocus=boardElement.contains(document.activeElement);
  boardElement.replaceChildren();
  for(let row=0;row<BOARD_SIZE;row++)for(let col=0;col<BOARD_SIZE;col++){
    const cellType=special(row,col),value=board[row][col];
    const cell=document.createElement('button');cell.type='button';cell.className=`daily-cell cell ${cellType==='+'||cellType==='−'||cellType==='×'||cellType==='÷'?'op':cellType}`;
    cell.setAttribute('role','gridcell');cell.setAttribute('aria-rowindex',String(row+1));cell.setAttribute('aria-colindex',String(col+1));cell.tabIndex=row===focusCell.row&&col===focusCell.col?0:-1;
    const specialLabel=cellType==='x2'?'case multiplicateur double':cellType==='x3'?'case multiplicateur triple':['+','−','×','÷'].includes(cellType)?`opération ${cellType}`:'case vide';
    cell.setAttribute('aria-label',`Ligne ${row+1}, colonne ${col+1}${value===null?`, ${specialLabel}`:`, tuile ${value}`}`);
    if(value!==null){cell.classList.add('filled');cell.setAttribute('aria-disabled','true');const tile=document.createElement('span');tile.className='daily-tile tile';tile.textContent=value;cell.append(tile)}
    else{
      if(cellType==='x2')cell.textContent='2×';else if(cellType==='x3')cell.textContent='3×';else if(['+','−','×','÷'].includes(cellType))cell.textContent=cellType;
      const canPlace=selected!==null&&!solved&&validatePlacement({board},row,col,rack[selected]).ok;
      cell.setAttribute('aria-disabled',String(!canPlace));
      cell.setAttribute('aria-label',`Ligne ${row+1}, colonne ${col+1}, ${specialLabel}${canPlace?', placement possible':''}`);
      cell.onclick=()=>place(row,col);
    }
    cell.onfocus=()=>{focusCell={row,col}};
    cell.onkeydown=event=>{
      let next={row,col};
      if(event.key==='ArrowUp')next.row=Math.max(0,row-1);else if(event.key==='ArrowDown')next.row=Math.min(BOARD_SIZE-1,row+1);else if(event.key==='ArrowLeft')next.col=Math.max(0,col-1);else if(event.key==='ArrowRight')next.col=Math.min(BOARD_SIZE-1,col+1);else return;
      event.preventDefault();focusCell=next;
      const target=boardElement.querySelector(`[aria-rowindex="${next.row+1}"][aria-colindex="${next.col+1}"]`);
      if(target){boardElement.querySelectorAll('[role="gridcell"]').forEach(item=>item.tabIndex=-1);target.tabIndex=0;target.focus()}
    };
    boardElement.append(cell);
  }
  if(restoreFocus)boardElement.querySelector(`[aria-rowindex="${focusCell.row+1}"][aria-colindex="${focusCell.col+1}"]`)?.focus();
}
function place(row,col){
  if(solved)return;
  if(selected===null){updateStatus('Choisissez d’abord une tuile dans votre chevalet.');return}
  updateStatus($('dailyStatus').textContent,false);
  const value=rack[selected];
  const result=validatePlacement({board},row,col,value);
  if(!result.ok){updateStatus('Ce placement ne forme pas une équation valide. Essayez une autre case.',true);return}
  board[row][col]=value;rack.splice(selected,1);selected=null;score+=result.points;
  if(!rack.length){
    solved=true;$('dailyComplete').hidden=false;
    $('completeSummary').textContent=`Problème ${randomId(date)} résolu le ${dateLabel} en ${initialRack.length} coups, pour ${score} points. Le prochain problème sera disponible demain.`;
    updateStatus('Bravo ! Toutes les tuiles sont posées.');window.MathableFireworks?.trigger(1,'');
  }else updateStatus(`${result.points} point${result.points===1?'':'s'} marqué${result.points===1?'':'s'}. Il reste ${rack.length} tuile${rack.length===1?'':'s'}.`);
  render();
}
function restart(){board=originalBoard.map(row=>[...row]);rack=[...initialRack];score=0;selected=null;solved=false;$('dailyComplete').hidden=true;updateStatus('Problème réinitialisé. Trouvez une suite de placements valide.');render()}
$('restartProblem').addEventListener('click',restart);
$('problemNumber').textContent=`Défi n° ${randomId(date)}`;
render();
