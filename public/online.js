import {special,starters,requiredOperations,validEquations as calculateEquations} from './game-rules.js';

'use strict';

(()=>{
  const $=id=>document.getElementById(id);
  const routeCode=location.pathname.match(/^\/partie\/([A-Za-z0-9]+)\/?$/)?.[1];
  const code=(new URLSearchParams(location.search).get('code')||routeCode)?.toUpperCase();
  const board=$('onlineBoard');
  let state=null;
  let selected=null;
  let lastRackClearEventId=0;
  let boardFocus={row:0,col:0};
  let exchangeMode=false;
  const selectedForExchange=new Set();
  const revealedOpponentMoves=new Set();
  const seenOpponentMoves=new Set();
  const animatedOpponentMoves=new Set();
  const pendingOpponentMoves=[];
  let replayTimer=null;
  let activeOpponentMove=null;
  let replayInitialized=false;
  let handledAbandonRequestId=null;
  let pendingOwnAbandonId=null;
  let abandonDialogAction=null;
  const abandonDialog=$('abandonDialog');
  abandonDialog.addEventListener('close',()=>{
    const action=abandonDialogAction;
    abandonDialogAction=null;
    action?.(abandonDialog.returnValue==='confirm');
  });
  function showAbandonDialog(title,message,confirmLabel,action){
    $('abandonDialogTitle').textContent=title;
    $('abandonDialogText').textContent=message;
    $('abandonDialogConfirm').textContent=confirmLabel;
    abandonDialog.returnValue='';
    abandonDialogAction=action;
    abandonDialog.showModal();
  }
  const socket=io({autoConnect:false});

  function squareType(row,col){return special(row,col)}
  function placementAt(row,col,value){
    if(row<0||row>=14||col<0||col>=14||state.board[row][col]!==null)return null;
    const type=squareType(row,col),required=requiredOperations[type],equations=calculateEquations(state.board,row,col,value);
    const scoringEquations=required?equations.filter(equation=>equation.types.includes(required)):equations;
    if(!scoringEquations.length)return null;
    return {points:value*scoringEquations.length*(type==='x2'?2:type==='x3'?3:1)};
  }
  function hasPossibleMove(){
    return state.hands[state.seat].some(value=>{
      for(let row=0;row<14;row++)for(let col=0;col<14;col++)if(placementAt(row,col,value))return true;
      return false;
    });
  }
  function moveId(move,index){return String(move.id??`${move.seat}-${move.r}-${move.c}-${index}`);}
  function replayNextOpponentMove(){
    if(!pendingOpponentMoves.length)return;
    const move=pendingOpponentMoves.shift();
    revealedOpponentMoves.add(move.id);
    activeOpponentMove=move.id;
    renderBoard();
    replayTimer=window.setTimeout(()=>{
      replayTimer=null;
      activeOpponentMove=null;
      replayNextOpponentMove();
    },450);
  }
  function queueOpponentMoves(next){
    const moves=next.moves||[];
    if(!replayInitialized){
      replayInitialized=true;
      const previousTurnIds=new Set((next.previousTurnMoves||[]).map((move,index)=>moveId(move,index)));
      for(const [index,move] of moves.entries()){
        const id=moveId(move,index);
        seenOpponentMoves.add(id);
        if(move.seat===next.seat||!previousTurnIds.has(id))continue;
        animatedOpponentMoves.add(id);
        pendingOpponentMoves.push({...move,id});
      }
    }else{
      for(const [index,move] of moves.entries()){
        if(move.seat===next.seat)continue;
        const id=moveId(move,index);
        if(seenOpponentMoves.has(id))continue;
        seenOpponentMoves.add(id);
        animatedOpponentMoves.add(id);
        pendingOpponentMoves.push({...move,id});
      }
    }
    if(replayTimer===null)replayNextOpponentMove();
  }
  function status(text,isError=false){$('onlineStatus').textContent=text;$('onlineStatus').classList.toggle('error',isError);}
  function activeForMe(){return state.mode==='simultaneous'||state.active===state.seat;}
  function render(){
    if(!state)return;
    $('gameTitle').textContent=`${state.players[0]} contre ${state.players[1]}`;
    $('gameCode').textContent=state.code;
    $('bagLabel').textContent=`Sac · ${state.bagCount}`;
    $('name0').textContent=state.players[0];$('name1').textContent=state.players[1];
    $('points0').textContent=state.scores[0];$('points1').textContent=state.scores[1];
    $('score0').classList.toggle('active',state.mode==='turn'&&state.active===0);
    $('score1').classList.toggle('active',state.mode==='turn'&&state.active===1);
    if(state.gameOver)$('turnLabel').textContent='Partie terminée';
    else if(state.mode==='simultaneous')$('turnLabel').textContent=state.passed?.[state.seat]?'Vous avez passé':'Coups simultanés';
    else $('turnLabel').textContent=state.active===state.seat?'Votre tour':`Tour de ${state.players[state.active]}`;
    const noPossibleMove=!state.gameOver&&activeForMe()&&!hasPossibleMove();
    $('gameHelp').textContent=state.gameOver?'Partie terminée. Les tuiles restantes ont été déduites des scores.':exchangeMode?'Sélectionnez les tuiles à remplacer, puis confirmez l’échange.':noPossibleMove?state.bagCount?'Aucun coup possible avec votre chevalet. Échangez des tuiles ou passez votre tour.':'Aucun coup possible avec votre chevalet. Passez votre tour.':state.mode==='simultaneous'?'Jouez quand vous le souhaitez ou échangez des tuiles. Après chaque coup, votre chevalet est complété.':'Posez des tuiles, échangez-en avant de jouer, ou passez votre tour.';
    $('turnButton').textContent=state.mode==='simultaneous'?'Passer':'Terminer mon tour';
    $('turnButton').disabled=state.gameOver||exchangeMode||(state.mode==='turn'&&state.active!==state.seat);
    $('exchangeButton').textContent=exchangeMode?(selectedForExchange.size?`Confirmer l’échange (${selectedForExchange.size})`:'Annuler l’échange'):'Échanger des tuiles';
    $('exchangeButton').disabled=state.gameOver||!activeForMe()||(!exchangeMode&&state.bagCount===0)||(state.mode==='turn'&&(state.active!==state.seat||(state.turnMoves||[]).length>0));
    $('passButton').hidden=state.mode==='simultaneous';
    $('passButton').disabled=state.gameOver||exchangeMode||(state.mode==='turn'&&state.active!==state.seat);
    $('abandonButton').disabled=state.gameOver;
    $('handCount').textContent=`(${state.hands[state.seat].length}/7)`;
    renderHand();renderBoard();
  }
  function renderHand(){
    const hand=$('onlineHand');hand.replaceChildren();
    state.hands[state.seat].forEach((value,index)=>{
      const tile=document.createElement('button');tile.type='button';tile.className='hand-tile';tile.textContent=value;
      tile.classList.toggle('selected',!exchangeMode&&selected===index);
      tile.classList.toggle('exchange-selected',exchangeMode&&selectedForExchange.has(index));
      tile.disabled=state.gameOver||!activeForMe();
      tile.setAttribute('aria-label',`Tuile ${value}${exchangeMode&&selectedForExchange.has(index)?', sélectionnée pour échange':selected===index?', sélectionnée':''}`);
      tile.onclick=()=>{
        if(exchangeMode){
          if(selectedForExchange.has(index))selectedForExchange.delete(index);
          else if(selectedForExchange.size>=state.bagCount){status('Le sac ne contient pas assez de tuiles.',true);return;}
          else selectedForExchange.add(index);
        }else selected=selected===index?null:index;
        render();
      };
      hand.append(tile);
    });
  }
  function renderBoard(){
    const restoreFocus=board.contains(document.activeElement);
    board.replaceChildren();
    const previousOpponentMoveIds=new Set((state.previousTurnMoves||[]).map((move,index)=>({move,id:moveId(move,index)})).filter(({move})=>move.seat!==state.seat).map(({id})=>id));
    const opponentMovesAt=new Map((state.moves||[]).map((move,index)=>({move,id:moveId(move,index)})).filter(({id})=>previousOpponentMoveIds.has(id)).map(({move,id})=>[`${move.r},${move.c}`,id]));
    for(let row=0;row<14;row++)for(let col=0;col<14;col++){
      const type=squareType(row,col),value=state.board[row][col];
      const opponentMoveId=opponentMovesAt.get(`${row},${col}`);
      const waitingForOpponentMove=opponentMoveId!==undefined&&!revealedOpponentMoves.has(opponentMoveId);
      const cell=document.createElement('button');cell.type='button';cell.className=`online-cell cell ${type==='+'||type==='−'||type==='×'||type==='÷'?'op':type}`;
      if(opponentMoveId!==undefined)cell.classList.add('last-opponent-turn');
      cell.setAttribute('role','gridcell');cell.setAttribute('aria-rowindex',String(row+1));cell.setAttribute('aria-colindex',String(col+1));cell.tabIndex=row===boardFocus.row&&col===boardFocus.col?0:-1;cell.setAttribute('aria-label',waitingForOpponentMove?`Ligne ${row+1}, colonne ${col+1}, coup adverse en cours de chargement`:`Ligne ${row+1}, colonne ${col+1}${value===null?type==='x2'?', case multiplicateur double':type==='x3'?', case multiplicateur triple':['+','−','×','÷'].includes(type)?`, opération ${type}`:', case vide':`, tuile ${value}`}`);
      if(value!==null&&!waitingForOpponentMove){
        const tile=document.createElement('span');tile.className='online-tile tile';tile.textContent=value;
        if(opponentMoveId===activeOpponentMove)tile.classList.add('opponent-arrival');
        cell.append(tile);
        cell.setAttribute('aria-disabled','true');
      }else{
        if(type==='x2')cell.textContent='2×';else if(type==='x3')cell.textContent='3×';else if(type==='+'||type==='−'||type==='×'||type==='÷')cell.textContent=type;
        const unavailable=exchangeMode||waitingForOpponentMove||state.gameOver||selected===null||!activeForMe();
        cell.setAttribute('aria-disabled',String(unavailable));
        if(!waitingForOpponentMove)cell.onclick=()=>{
            if(unavailable||selected===null)return;
            const value=state.hands[state.seat][selected];
            if(!placementAt(row,col,value)){status('Placement invalide.',true);return;}
            socket.emit('game:place',{code:state.code,r:row,c:col,v:value});
            selected=null;render();status('');
          };
      }
      if(value!==null&&starters.some(cell=>cell[0]===row&&cell[1]===col))cell.classList.add('center');
      cell.onfocus=()=>{boardFocus={row,col}};
      cell.onkeydown=event=>{
        let next={row,col};
        if(event.key==='ArrowUp')next.row=Math.max(0,row-1);
        else if(event.key==='ArrowDown')next.row=Math.min(13,row+1);
        else if(event.key==='ArrowLeft')next.col=Math.max(0,col-1);
        else if(event.key==='ArrowRight')next.col=Math.min(13,col+1);
        else return;
        event.preventDefault();boardFocus=next;
        const target=board.querySelector(`[aria-rowindex="${next.row+1}"][aria-colindex="${next.col+1}"]`);
        if(target){board.querySelectorAll('[role="gridcell"]').forEach(item=>item.tabIndex=-1);target.tabIndex=0;target.focus();}
      };
      board.append(cell);
    }
    if(restoreFocus)board.querySelector(`[aria-rowindex="${boardFocus.row+1}"][aria-colindex="${boardFocus.col+1}"]`)?.focus();
  }

  $('turnButton').onclick=()=>socket.emit(state.mode==='turn'?'game:end-turn':'game:pass',{code});
  $('passButton').onclick=()=>socket.emit('game:pass',{code});
  $('abandonButton').onclick=()=>showAbandonDialog('Abandonner la partie ?','Demander à votre adversaire de terminer la partie ?','Envoyer la demande',confirmed=>{if(confirmed)socket.emit('game:abandon',{code});});
  $('exchangeButton').onclick=()=>{
    if(!exchangeMode){exchangeMode=true;selected=null;selectedForExchange.clear();render();status('Choisissez une ou plusieurs tuiles à échanger.');return;}
    if(!selectedForExchange.size){exchangeMode=false;render();status('');return;}
    if(selectedForExchange.size>state.bagCount){status('Le sac ne contient pas assez de tuiles.',true);return;}
    const values=[...selectedForExchange].map(index=>state.hands[state.seat][index]);
    socket.emit('game:exchange',{code:state.code,values});
    exchangeMode=false;selectedForExchange.clear();selected=null;render();status('');
  };
  socket.on('connect',()=>socket.emit('game:join',{code}));
  socket.on('game:state',next=>{
    const previousOwnRequest=pendingOwnAbandonId;
    const rackClear=next.lastRackClear;
    if(rackClear&&rackClear.id>lastRackClearEventId){
      if(state)window.MathableFireworks?.trigger(rackClear.streak,next.players[rackClear.seat]);
      lastRackClearEventId=rackClear.id;
    }
    state=next;selected=null;exchangeMode=false;selectedForExchange.clear();render();
    const request=next.abandonRequest;
    if(request?.seat===next.seat){
      pendingOwnAbandonId=request.id;
      status('Demande envoyée à votre adversaire.');
    }else if(!request&&previousOwnRequest&&!next.gameOver){
      pendingOwnAbandonId=null;
      status('Votre adversaire a refusé la demande.');
    }else if(request&&request.seat!==next.seat&&request.id!==handledAbandonRequestId){
      handledAbandonRequestId=request.id;
      showAbandonDialog('Demande d’abandon',`${next.players[request.seat]} souhaite terminer la partie. Acceptez-vous l’abandon ?`,'Accepter',accepted=>socket.emit('game:abandon-response',{code,accept:accepted}));
    }else if(!request){
      handledAbandonRequestId=null;
      if(next.gameOver)pendingOwnAbandonId=null;
      else status('');
    }
    queueOpponentMoves(next);
  });
  socket.on('game:error',error=>{render();status(({partie_introuvable:'Partie introuvable ou accès non autorisé.',partie_terminee:'Cette partie est terminée.',coup_invalide:'Action invalide ou ce n’est pas votre tour.',echange_invalide:'Échange impossible. Vérifiez les tuiles sélectionnées et le contenu du sac.'})[error.error]||'Action impossible.',true)});
  socket.on('connect_error',()=>status('Connexion refusée. Connectez-vous avec le compte invité.',true));

  if(!code){status('Code de partie manquant.',true);return;}
  fetch('/api/me').then(response=>{if(!response.ok)throw new Error('auth');return response.json();}).then(()=>socket.connect()).catch(()=>{location.href='/duel';});
})();
