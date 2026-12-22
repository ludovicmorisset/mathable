import crypto from 'node:crypto';
import {newState,applyPlacement} from './game/rules.js';

function shuffle(items){
  for(let index=items.length-1;index>0;index--){
    const swap=Math.floor(Math.random()*(index+1));
    [items[index],items[swap]]=[items[swap],items[index]];
  }
  return items;
}

function finishGame(state){
  if(state.gameOver)return;
  for(let player=0;player<state.hands.length;player++)state.scores[player]-=state.hands[player].reduce((total,value)=>total+value,0);
  state.gameOver=true;
}

function initialGameState(){
  const state=newState();
  state.rackClearStreak=[0,0];
  state.rackClearedThisTurn=[false,false];
  state.rackClearEventId=0;
  state.lastRackClear=null;
  state.bag=shuffle(state.bag);
  for(const hand of state.hands){
    while(hand.length<7&&state.bag.length)hand.push(state.bag.pop());
  }
  state.passed=[false,false];
  state.moves=[];
  state.turnMoves=[];
  state.previousTurnMoves=[];
  state.turnNumber=0;
  state.rackBonusEarned=[false,false];
  return state;
}

function cookieValue(cookie,name){
  return cookie?.split(';').map(part=>part.trim()).find(part=>part.startsWith(`${name}=`))?.slice(name.length+1);
}

function publicState(state,seat,mode,code,players){
  return {...state,bag:[],bagCount:state.bag.length,hands:state.hands.map((hand,index)=>index===seat?hand:hand.map(()=>null)),mode,code,seat,players,abandonRequest:state.abandonRequest??null};
}

function recordRackClear(state,seat,game){
  state.rackClearStreak??=[0,0];
  state.rackClearedThisTurn??=[false,false];
  state.rackClearStreak[seat]=(state.rackClearStreak[seat]||0)+1;
  state.rackClearedThisTurn[seat]=true;
  state.rackClearEventId=(state.rackClearEventId||0)+1;
  state.lastRackClear={id:state.rackClearEventId,seat,streak:state.rackClearStreak[seat],mode:game.mode,turn:state.turnNumber||0,gameOver:state.gameOver,gameCode:game.code};
}

export function registerSocialApi(app,{pool,auth,notifyGameCreated}){
  const friendshipInsert=`INSERT INTO friendships(user_id,friend_id,requested_by,status)
    VALUES($1,$2,$1,'pending')
    ON CONFLICT(user_id,friend_id) DO NOTHING`;
  app.get('/api/me',auth,async(req,res)=>{
    const result=await pool.query('SELECT id,username,email FROM users WHERE id=$1',[req.user.id]);
    res.json(result.rows[0]||null);
  });

  app.get('/api/friends',auth,async(req,res)=>{
    const result=await pool.query(`SELECT f.user_id,f.friend_id,f.requested_by,f.status,f.created_at,
      CASE WHEN f.user_id=$1 THEN other.username ELSE sender.username END AS username,
      CASE WHEN f.user_id=$1 THEN f.friend_id ELSE f.user_id END AS other_id,
      (f.requested_by=$1) AS sent
      FROM friendships f
      JOIN users other ON other.id=CASE WHEN f.user_id=$1 THEN f.friend_id ELSE f.user_id END
      JOIN users sender ON sender.id=f.requested_by
      WHERE f.user_id=$1 OR f.friend_id=$1
      ORDER BY f.status,f.created_at`,[req.user.id]);
    res.json(result.rows);
  });

  app.post('/api/friends/requests',auth,async(req,res)=>{
    const username=String(req.body.username||'').trim().toLowerCase();
    if(!/^[a-z0-9_]{3,20}$/.test(username))return res.status(400).json({error:'pseudo_invalide'});
    const target=await pool.query('SELECT id FROM users WHERE lower(username)=$1 AND verified=true',[username]);
    if(!target.rowCount||target.rows[0].id===req.user.id)return res.status(404).json({error:'joueur_introuvable'});
    const targetId=target.rows[0].id;
    const first=req.user.id<targetId?req.user.id:targetId;
    const second=req.user.id<targetId?targetId:req.user.id;
    const client=await pool.connect();
    try{
      await client.query('BEGIN');
      await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))',[`${first}:${second}`]);
      const existing=await client.query('SELECT status FROM friendships WHERE (user_id=$1 AND friend_id=$2) OR (user_id=$2 AND friend_id=$1) FOR UPDATE',[req.user.id,targetId]);
      if(existing.rowCount){
        await client.query('ROLLBACK');
        return res.status(409).json({error:existing.rows[0].status==='accepted'?'deja_amis':'demande_existante'});
      }
      await client.query(friendshipInsert,[req.user.id,targetId]);
      await client.query('COMMIT');
      res.status(201).json({ok:true});
    }catch(error){
      await client.query('ROLLBACK').catch(()=>{});
      throw error;
    }finally{client.release()}
  });

  app.post('/api/friends/requests/:userId/accept',auth,async(req,res)=>{
    const result=await pool.query(`UPDATE friendships SET status='accepted'
      WHERE user_id=$1 AND friend_id=$2 AND status='pending' AND requested_by=$1 RETURNING user_id`,[req.params.userId,req.user.id]);
    if(!result.rowCount)return res.status(404).json({error:'demande_introuvable'});
    res.json({ok:true});
  });

  app.delete('/api/friends/:userId',auth,async(req,res)=>{
    await pool.query('DELETE FROM friendships WHERE ((user_id=$1 AND friend_id=$2) OR (user_id=$2 AND friend_id=$1)) AND (status=\'accepted\' OR requested_by=$1)',[req.user.id,req.params.userId]);
    res.json({ok:true});
  });

  app.get('/api/games',auth,async(req,res)=>{
    const result=await pool.query(`SELECT g.id,g.code,g.mode,g.updated_at,
      g.created_at,
      array_agg(u.username ORDER BY gp.seat) AS players,
      max(COALESCE((g.state->'scores'->>gp.seat)::INT,0)) FILTER (WHERE gp.user_id=$1) AS my_score,
      max(COALESCE((g.state->'scores'->>gp.seat)::INT,0)) FILTER (WHERE gp.user_id<>$1) AS opponent_score,
      max(u.username) FILTER (WHERE gp.user_id<>$1) AS opponent,
      bool_or(g.mode='turn' AND gp.user_id=$1 AND gp.seat=(g.state->>'active')::INT AND (g.state->>'gameOver') IS DISTINCT FROM 'true') AS my_turn,
      max(u.username) FILTER (WHERE g.mode='turn' AND gp.seat=(g.state->>'active')::INT AND (g.state->>'gameOver') IS DISTINCT FROM 'true') AS active_player,
      bool_or(COALESCE((g.state->>'gameOver')::BOOLEAN,FALSE)) AS game_over
      FROM games g JOIN game_players gp ON gp.game_id=g.id JOIN users u ON u.id=gp.user_id
      WHERE g.id IN (SELECT game_id FROM game_players WHERE user_id=$1)
      GROUP BY g.id ORDER BY g.updated_at DESC`,[req.user.id]);
    res.json(result.rows);
  });

  app.post('/api/games',auth,async(req,res)=>{
    const username=String(req.body.friend||'').trim().toLowerCase();
    const mode=req.body.mode==='simultaneous'?'simultaneous':'turn';
    if(!username)return res.status(400).json({error:'ami_requis'});
    const result=await pool.query(`SELECT u.id FROM users u JOIN friendships f
      ON f.status='accepted' AND ((f.user_id=$1 AND f.friend_id=u.id) OR (f.friend_id=$1 AND f.user_id=u.id))
      WHERE lower(u.username)=$2 AND u.verified=true`,[req.user.id,username]);
    if(!result.rowCount)return res.status(404).json({error:'ami_introuvable'});
    const client=await pool.connect();
    try{
      await client.query('BEGIN');
      const code=crypto.randomBytes(3).toString('hex').toUpperCase();
      const state=initialGameState();
      const game=await client.query('INSERT INTO games(code,state,mode,created_by) VALUES($1,$2,$3,$4) RETURNING id,code,mode',[code,JSON.stringify(state),mode,req.user.id]);
      await client.query('INSERT INTO game_players(game_id,user_id,seat) VALUES($1,$2,0),($1,$3,1)',[game.rows[0].id,req.user.id,result.rows[0].id]);
      await client.query('COMMIT');
      if(notifyGameCreated)Promise.resolve().then(()=>notifyGameCreated({gameId:game.rows[0].id,createdBy:req.user.id})).catch(error=>console.error('Notification de création de partie impossible:',error.message));
      res.status(201).json(game.rows[0]);
    }catch(error){
      await client.query('ROLLBACK');
      res.status(500).json({error:'creation_partie_impossible'});
    }finally{client.release();}
  });

  app.post('/api/games/join',auth,async(req,res)=>{
    const code=String(req.body.code||'').trim().toUpperCase();
    const game=await pool.query(`SELECT g.id,g.code,g.mode,gp.seat FROM games g
      JOIN game_players gp ON gp.game_id=g.id AND gp.user_id=$2 WHERE g.code=$1`,[code,req.user.id]);
    if(!game.rowCount)return res.status(404).json({error:'invitation_introuvable'});
    res.json(game.rows[0]);
  });
}

export function registerGameSockets(io,{pool,sessions,notifyTurn,notifyGameEvent,resolveSession}){
  const socketLimiters=new Map();
  io.use((socket,next)=>{
    const sessionId=cookieValue(socket.handshake.headers.cookie,'mathable_session');
    if(!sessionId||!resolveSession)return next(new Error('authentification_requise'));
    const authenticate=user=>{
      if(!user)return next(new Error('authentification_requise'));
      const userId=user.id;
      let limiter=socketLimiters.get(userId);
      if(!limiter){
        if(socketLimiters.size>=10000)return next(new Error('trop_de_connexions'));
        limiter={active:0};
        socketLimiters.set(userId,limiter);
      }
      if(limiter.active>=3){if(!limiter.active)socketLimiters.delete(userId);return next(new Error('trop_de_connexions'))}
      limiter.active++;
      socket.data.userId=userId;
      socket.data.sessionId=sessionId;
      socket.data.socketLimiter=limiter;
      next();
    };
    try{
      const result=resolveSession(sessionId,{refresh:true});
      if(result&&typeof result.then==='function')result.then(authenticate).catch(next);
      else authenticate(result);
    }catch(error){next(error)}
  });

  async function sendState(gameId){
    const connected=await io.in(gameId).fetchSockets();
    const result=await pool.query(`SELECT g.code,g.mode,g.state,gp.seat,u.username
      FROM games g JOIN game_players gp ON gp.game_id=g.id JOIN users u ON u.id=gp.user_id
      WHERE g.id=$1 ORDER BY gp.seat`,[gameId]);
    if(!result.rowCount)return;
    const {code,mode,state}=result.rows[0];
    const players=result.rows.map(row=>row.username);
    for(const member of connected){
      const seat=member.data.gameSeats?.[gameId];
      if(seat===undefined)continue;
      member.emit('game:state',publicState(state,seat,mode,code,players));
    }
  }

  io.on('connection',socket=>{
    socket.join(`user:${socket.data.userId}`);
    socket.join(`session:${crypto.createHash('sha256').update(socket.data.sessionId).digest('hex')}`);
    const register=socket.on.bind(socket);
    let eventWindow={startedAt:Date.now(),count:0};
    socket.on=(event,handler)=>register(event,(...args)=>{
      if(event.startsWith('game:')){
        const now=Date.now();
        if(now-eventWindow.startedAt>=10000)eventWindow={startedAt:now,count:0};
        if(eventWindow.count>=60){socket.emit('game:error',{error:'trop_de_requetes'});return}
        eventWindow.count++;
      }
      return Promise.resolve().then(async()=>{
        const user=await resolveSession(socket.data.sessionId,{refresh:true});
        if(!user||user.id!==socket.data.userId){
          socket.emit('game:error',{error:'authentification_requise'});
          socket.disconnect(true);
          return;
        }
        return handler(...args);
      }).catch(error=>{
        console.error(`Erreur Socket.IO (${event}):`,error.message);
        if(event.startsWith('game:'))socket.emit('game:error',{error:'requete_impossible'});
      });
    });
    socket.data.gameSeats={};
    socket.once('disconnect',()=>{
      const limiter=socket.data.socketLimiter;
      if(limiter){
        limiter.active=Math.max(0,limiter.active-1);
        if(!limiter.active&&socketLimiters.get(socket.data.userId)===limiter)socketLimiters.delete(socket.data.userId);
      }
    });

    socket.on('game:join',async({code}={})=>{
      const result=await pool.query(`SELECT g.id,g.code,g.mode,g.state,gp.seat,gp.user_id,u.username
        FROM games g JOIN game_players gp ON gp.game_id=g.id JOIN users u ON u.id=gp.user_id
        WHERE g.code=$1 AND g.id IN (SELECT game_id FROM game_players WHERE user_id=$2) ORDER BY gp.seat`,[String(code||'').toUpperCase(),socket.data.userId]);
      if(result.rowCount!==2){socket.emit('game:error',{error:'partie_introuvable'});return;}
      const gameId=result.rows[0].id;
      socket.join(gameId);
      const own=result.rows.find(row=>row.user_id===socket.data.userId);
      if(!own){socket.emit('game:error',{error:'partie_introuvable'});return;}
      socket.data.gameSeats[gameId]=own.seat;
      socket.emit('game:state',publicState(result.rows[0].state,own.seat,result.rows[0].mode,result.rows[0].code,result.rows.map(row=>row.username)));
      await sendState(gameId);
    });

    async function updateGame(payload,action){
      const code=String(payload?.code||'').toUpperCase();
      const client=await pool.connect();
      let gameId;
      let nextTurnNotification=null;
      let gameEvent=null;
      try{
        await client.query('BEGIN');
        const result=await client.query(`SELECT g.id,g.code,g.mode,g.state,gp.seat FROM games g
          JOIN game_players gp ON gp.game_id=g.id WHERE g.code=$1 AND gp.user_id=$2 FOR UPDATE OF g`,[code,socket.data.userId]);
        if(!result.rowCount)throw new Error('partie_introuvable');
        const game=result.rows[0];
        gameId=game.id;
        const state=game.state;
        const seat=game.seat;
        const previousActive=state.active;
        if(state.gameOver)throw new Error('partie_terminee');
        const wasGameOver=state.gameOver;
        const previousAbandonRequest=state.abandonRequest;
        await action({client,game,state,seat});
        if(!wasGameOver&&state.gameOver)gameEvent={event:'finished',state:{...state,code:game.code}};
        if(!wasGameOver&&!previousAbandonRequest&&state.abandonRequest&&state.abandonRequest.seat===seat)gameEvent={event:'abandon-request',requesterSeat:seat,state:{...state,code:game.code}};
        if(!wasGameOver&&state.abandonRequest===null&&previousAbandonRequest&&previousAbandonRequest.seat!==seat&&!state.gameOver)gameEvent={event:'abandon-declined',requesterSeat:previousAbandonRequest.seat,state:{...state,code:game.code}};
        if(game.mode==='turn'&&!state.gameOver&&state.active!==previousActive){
          const nextPlayer=await client.query('SELECT user_id FROM game_players WHERE game_id=$1 AND seat=$2',[gameId,state.active]);
          if(nextPlayer.rowCount)nextTurnNotification={gameId,userId:nextPlayer.rows[0].user_id};
        }
        await client.query('UPDATE games SET state=$1,updated_at=now() WHERE id=$2',[JSON.stringify(state),gameId]);
        await client.query('COMMIT');
      }catch(error){
        await client.query('ROLLBACK').catch(rollbackError=>console.error('Rollback de partie impossible:',rollbackError.message));
        const publicError=['partie_introuvable','echange_invalide'].includes(error.message)?error.message:'coup_invalide';
        socket.emit('game:error',{error:publicError});
        return;
      }finally{client.release();}
      await sendState(gameId);
      if(nextTurnNotification&&notifyTurn)Promise.resolve().then(()=>notifyTurn(nextTurnNotification)).catch(error=>console.error('Notification de tour impossible:',error.message));
      if(gameEvent&&notifyGameEvent)Promise.resolve().then(()=>notifyGameEvent({gameId,...gameEvent})).catch(error=>console.error('Notification de partie impossible:',error.message));
    }

    socket.on('game:place',payload=>updateGame(payload,async({game,state,seat})=>{
      if(game.mode==='turn'&&state.active!==seat)throw new Error('tour_invalide');
      const value=Number(payload?.v);
      if(!Number.isInteger(value)||!state.hands[seat].includes(value))throw new Error('tuile_invalide');
      const row=Number(payload.r),col=Number(payload.c);
      const move=applyPlacement(state,seat,row,col,value);
      if(!move.ok)throw new Error('placement_invalide');
      state.moves??=[];
      state.turnMoves??=[];
      const playedMove={id:state.moves.length,turn:state.turnNumber??0,seat,r:row,c:col,v:value,points:move.points};
      state.moves.push(playedMove);
      state.turnMoves.push(playedMove);
      if(game.mode==='turn'&&move.emptiedHand){
        state.rackBonusEarned??=[false,false];
        if(!state.rackBonusEarned[seat]){state.scores[seat]+=50;state.rackBonusEarned[seat]=true;}
        if(!state.rackClearedThisTurn?.[seat])recordRackClear(state,seat,game);
      }else if(game.mode==='simultaneous'&&move.emptiedHand){
        state.rackBonusEarned??=[false,false];
        if(!state.rackBonusEarned[seat]){state.scores[seat]+=50;state.rackBonusEarned[seat]=true;}
        state.rackClearStreak??=[0,0];
        state.rackClearStreak[seat]=(state.rackClearStreak[seat]||0)+1;
        state.rackClearEventId=(state.rackClearEventId||0)+1;
        state.lastRackClear={id:state.rackClearEventId,seat,streak:state.rackClearStreak[seat],mode:game.mode,turn:state.turnNumber||0,gameOver:false,gameCode:game.code};
      }
      state.passed=[false,false];
      if(game.mode==='simultaneous'){
        state.rackBonusEarned??=[false,false];
        if(!move.emptiedHand&&state.hands[seat].length>0)state.rackBonusEarned[seat]=false;
        state.previousTurnMoves=[playedMove];
        state.turnMoves=[];
        state.turnNumber=(state.turnNumber??0)+1;
        while(state.hands[seat].length<7&&state.bag.length)state.hands[seat].push(state.bag.pop());
      }
      if(game.mode==='turn'&&state.rackClearedThisTurn?.[seat])state.lastRackClear={...state.lastRackClear,gameOver:!state.bag.length&&!state.hands[seat].length};
      if(!state.bag.length&&!state.hands[seat].length)finishGame(state);
      if(game.mode==='turn'&&state.rackClearedThisTurn?.[seat]&&state.lastRackClear)state.lastRackClear={...state.lastRackClear,gameOver:state.gameOver};
      if(game.mode==='turn'&&state.rackClearedThisTurn?.[seat]&&state.gameOver)state.rackClearStreak[seat]=0;
    }));

    socket.on('game:end-turn',payload=>updateGame(payload,async({game,state,seat})=>{
      if(game.mode!=='turn'||state.active!==seat)throw new Error('tour_invalide');
      state.previousTurnMoves=state.turnMoves??[];
      state.turnMoves=[];
      state.turnNumber=(state.turnNumber??0)+1;
      while(state.hands[seat].length<7&&state.bag.length)state.hands[seat].push(state.bag.pop());
      state.rackClearStreak??=[0,0];
      state.rackClearedThisTurn??=[false,false];
      if(!state.rackClearedThisTurn[seat])state.rackClearStreak[seat]=0;
      state.rackClearedThisTurn[seat]=false;
      if(state.lastRackClear?.seat===seat)state.lastRackClear=null;
      state.active=1-seat;
      state.passed=[false,false];
      state.rackBonusEarned=[false,false];
      if(!state.bag.length&&state.hands[seat].length===0)finishGame(state);
    }));

    socket.on('game:pass',payload=>updateGame(payload,async({game,state,seat})=>{
      if(game.mode==='turn'&&state.active!==seat)throw new Error('tour_invalide');
      state.passed??=[false,false];
      state.passed[seat]=true;
      if(game.mode==='turn'){
        state.previousTurnMoves=state.turnMoves??[];
        state.turnMoves=[];
        state.turnNumber=(state.turnNumber??0)+1;
        while(state.hands[seat].length<7&&state.bag.length)state.hands[seat].push(state.bag.pop());
        state.rackClearStreak??=[0,0];
        state.rackClearedThisTurn??=[false,false];
        if(!state.rackClearedThisTurn[seat])state.rackClearStreak[seat]=0;
        state.rackClearedThisTurn[seat]=false;
        if(state.lastRackClear?.seat===seat)state.lastRackClear=null;
        state.active=1-seat;
        state.rackBonusEarned=[false,false];
      }else{
        state.previousTurnMoves=[];
        state.turnNumber=(state.turnNumber??0)+1;
      }
      if(state.passed.every(Boolean)&&!state.bag.length)finishGame(state);
    }));

    socket.on('game:exchange',payload=>updateGame(payload,async({game,state,seat})=>{
      if(game.mode==='turn'&&(state.active!==seat||(state.turnMoves??[]).length))throw new Error('echange_invalide');
      const values=Array.isArray(payload?.values)?payload.values.map(Number):[];
      if(!values.length||values.length>7||values.length>state.bag.length||values.some(value=>!Number.isInteger(value)))throw new Error('echange_invalide');
      const hand=[...state.hands[seat]];
      for(const value of values){const index=hand.indexOf(value);if(index<0)throw new Error('echange_invalide');hand.splice(index,1)}
      state.hands[seat]=hand;
      state.bag.push(...values);
      shuffle(state.bag);
      for(let index=0;index<values.length;index++)state.hands[seat].push(state.bag.pop());
      state.previousTurnMoves=[];
      state.turnMoves=[];
      state.turnNumber=(state.turnNumber??0)+1;
      if(game.mode==='turn'){
        while(state.hands[seat].length<7&&state.bag.length)state.hands[seat].push(state.bag.pop());
        state.rackClearStreak??=[0,0];
        state.rackClearedThisTurn??=[false,false];
        if(!state.rackClearedThisTurn[seat])state.rackClearStreak[seat]=0;
        state.rackClearedThisTurn[seat]=false;
        if(state.lastRackClear?.seat===seat)state.lastRackClear=null;
        state.active=1-seat;
        state.passed=[false,false];
        state.rackBonusEarned=[false,false];
      }else{
        state.passed??=[false,false];
        state.passed[seat]=true;
      }
    }));

    socket.on('game:abandon',payload=>updateGame(payload,async({state,seat})=>{
      if(state.abandonRequest)throw new Error('abandon_invalide');
      state.abandonRequest={id:crypto.randomBytes(8).toString('hex'),seat};
    }));

    socket.on('game:abandon-response',payload=>updateGame(payload,async({state,seat})=>{
      const request=state.abandonRequest;
      if(!request||request.seat===seat)throw new Error('abandon_invalide');
      state.abandonRequest=null;
      if(payload?.accept!==true)return;
      finishGame(state);
      state.abandoned=true;
    }));
  });
}
