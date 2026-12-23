import 'dotenv/config';
import express from 'express';
import http from 'node:http';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import helmet from 'helmet';
import rateLimit from 'express-rate-limit';
import {Server} from 'socket.io';
import pg from 'pg';
import crypto from 'node:crypto';
import {makeBag} from './game/rules.js';
import {renderBoardPng} from './game/board-image.js';
import {hashPassword,verifyPassword,validPassword,validResetCode,parseTrustProxy,code,digest} from './auth.js';
import {registerSocialApi,registerGameSockets} from './social.js';
import {sendBrandedEmail,sendCodeEmail} from './email.js';
import {runMigrations} from './migrations.js';
import {createAuthAttemptStore,createPostgresRateLimitStore} from './auth-attempts.js';
import {registerPageRoutes} from './pages.js';
import {validateDailyProgress} from './daily-progress.js';

const {Pool}=pg;
const publicDirectory=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'../../public');
const app=express();
const trustProxy=parseTrustProxy(process.env.TRUST_PROXY);
if(trustProxy)app.set('trust proxy',trustProxy);
const server=http.createServer(app);
const io=new Server(server,{cors:{origin:false}});
const pool=new Pool(process.env.PGHOST?{
  host:process.env.PGHOST,
  port:Number(process.env.PGPORT||5432),
  database:process.env.PGDATABASE,
  user:process.env.PGUSER,
  password:process.env.PGPASSWORD
}:{connectionString:process.env.DATABASE_URL});

app.use(helmet({contentSecurityPolicy:{
  reportOnly:true,
  directives:{
    defaultSrc:["'self'"],
    scriptSrc:["'self'","'unsafe-inline'"],
    styleSrc:["'self'","'unsafe-inline'",'https://fonts.googleapis.com'],
    styleSrcAttr:["'unsafe-inline'"],
    fontSrc:["'self'",'https://fonts.gstatic.com','data:'],
    imgSrc:["'self'",'data:'],
    connectSrc:["'self'",'ws:','wss:'],
    objectSrc:["'none'"],
    baseUri:["'self'"]
  }
}}));
const ipRateLimitStore=createPostgresRateLimitStore(pool,{namespace:'global'});
app.use(rateLimit({windowMs:15*60*1000,max:300,standardHeaders:true,legacyHeaders:false,store:ipRateLimitStore,passOnStoreError:false}));
app.use(express.json({limit:'100kb'}));

const ipLimit=(namespace,max)=>rateLimit({windowMs:15*60*1000,max,standardHeaders:true,legacyHeaders:false,passOnStoreError:false,store:createPostgresRateLimitStore(pool,{namespace})});
const authenticationLimit=ipLimit('authentication',10);
const verificationLimit=ipLimit('verification',10);
const passwordRecoveryLimit=ipLimit('password-recovery',5);
const authAttempts=createAuthAttemptStore(pool);
const sessions=new Map();
const accountLimit=(field,limit=10,namespace=field)=>async(req,res,next)=>{
  const value=String(req.body?.[field]||'').trim().toLowerCase();
  if(!value)return next();
  try{
    const attempts=await authAttempts.increment(namespace,value);
    if(attempts>limit)return res.status(429).json({error:'trop_de_tentatives'});
    next();
  }catch(error){
    console.error('Limitation des tentatives indisponible:',error.message);
    res.status(503).json({error:'service_indisponible'});
  }
};
const sessionDuration=30*24*60*60*1000;
const sessionCacheLimit=10000;
const cacheSessionTimer=setInterval(()=>{
  const now=Date.now();
  for(const [id,user] of sessions)if(user.expiresAt<=now)sessions.delete(id);
},5*60*1000);
cacheSessionTimer.unref();
const asyncHandler=handler=>(req,res,next)=>Promise.resolve(handler(req,res,next)).catch(next);

registerPageRoutes(app,publicDirectory,{
  resolveSession,
  sessionId,
  staticMiddleware:express.static(publicDirectory,{fallthrough:true,setHeaders(res,filePath){
    if(['daily.html','daily.js','daily-problems.js'].includes(path.basename(filePath)))res.setHeader('Cache-Control','no-store');
  }})
});

for(const method of ['get','post','put','patch','delete']){
  const register=app[method].bind(app);
  app[method]=(path,...handlers)=>register(path,...handlers.map(handler=>typeof handler==='function'?asyncHandler(handler):handler));
}

function cacheSession(id,user){
  sessions.delete(id);
  sessions.set(id,user);
  while(sessions.size>sessionCacheLimit)sessions.delete(sessions.keys().next().value);
}

function sessionId(req){return req.headers.cookie?.match(/(?:^|;\s*)mathable_session=([^;]+)/)?.[1]||null}
function issueSessionCookie(res,rememberMe){
  const id=crypto.randomBytes(32).toString('hex');
  const expiresAt=new Date(Date.now()+sessionDuration);
  const persistent=rememberMe?`Max-Age=${Math.floor(sessionDuration/1000)}; `:'';
  res.setHeader('Set-Cookie',`mathable_session=${id}; HttpOnly; SameSite=Lax; Path=/; ${persistent}${process.env.NODE_ENV==='production'?'Secure;':''}`);
  return {id,expiresAt};
}
async function resolveSession(id,{refresh=false}={}){
  if(!id)return null;
  const cached=sessions.get(id);
  if(!refresh&&cached&&cached.expiresAt>Date.now())return cached;
  if(cached)sessions.delete(id);
  const result=await pool.query('SELECT u.id,u.email,u.username,s.expires_at FROM auth_sessions s JOIN users u ON u.id=s.user_id WHERE s.session_hash=$1 AND s.expires_at>now()',[digest(id)]);
  if(!result.rowCount)return null;
  const user={id:result.rows[0].id,email:result.rows[0].email,username:result.rows[0].username,expiresAt:new Date(result.rows[0].expires_at).getTime()};
  cacheSession(id,user);
  return user;
}
async function auth(req,res,next){
  try{
    const user=await resolveSession(sessionId(req),{refresh:true});
    if(!user)return res.status(401).json({error:'authentification_requise'});
    req.user=user;
    next();
  }catch(error){
    console.error('Validation de session impossible:',error.message);
    res.status(503).json({error:'base_indisponible'});
  }
}

app.post('/api/auth/register',authenticationLimit,accountLimit('email',10,'register-email'),async(req,res)=>{
  const email=String(req.body.email||'').trim().toLowerCase();
  const username=String(req.body.username||'').trim().toLowerCase();
  const password=String(req.body.password||'');
  if(!email.includes('@')||!/^[a-z0-9_]{3,20}$/.test(username)||!validPassword(password))return res.status(400).json({error:'inscription_invalide'});
  if(!process.env.SMTP_HOST&&process.env.NODE_ENV==='production')return res.status(503).json({error:'smtp_requis'});
  let client,deliveryFailed=false;
  try{
    client=await pool.connect();
    await client.query('BEGIN');
    const passwordHash=await hashPassword(password);
    const result=await client.query('INSERT INTO users(email,username,password_hash) VALUES($1,$2,$3) RETURNING id,email',[email,username,passwordHash]);
    const verificationCode=code();
    await client.query('INSERT INTO verification_codes(user_id,purpose,code_hash,expires_at) VALUES($1,$2,$3,now()+interval \'15 minutes\')',[result.rows[0].id,'verify',digest(verificationCode)]);
    let developmentCode=false;
    try{developmentCode=await sendCodeEmail(email,verificationCode)}catch(error){deliveryFailed=true;throw error}
    await client.query('COMMIT');
    res.status(201).json({message:'code_envoye',...(developmentCode?{developmentCode:verificationCode}:{})});
  }catch(error){
    if(client)await client.query('ROLLBACK').catch(()=>{});
    const duplicate=error.code==='23505';
    const status=deliveryFailed?503:duplicate?409:500;
    const publicError=deliveryFailed?'smtp_indisponible':duplicate?'email_ou_pseudo_deja_utilise':'requete_impossible';
    res.status(status).json({error:publicError});
  }finally{client?.release()}
});

app.post('/api/auth/verify',verificationLimit,accountLimit('email',10,'verify-email'),async(req,res)=>{
  const email=String(req.body.email||'').trim().toLowerCase();
  const value=String(req.body.code||'');
  let client;
  try{
    client=await pool.connect();
    await client.query('BEGIN');
    const result=await client.query(`SELECT u.id,vc.id code_id,vc.code_hash,vc.attempts FROM users u JOIN verification_codes vc ON vc.user_id=u.id
      WHERE u.email=$1 AND vc.purpose='verify' AND vc.used_at IS NULL AND vc.expires_at>now() ORDER BY vc.id DESC LIMIT 1 FOR UPDATE OF vc`,[email]);
    if(!result.rowCount||result.rows[0].attempts>=5){await client.query('ROLLBACK');return res.status(400).json({error:'code_expire_ou_bloque'})}
    const row=result.rows[0];
    await client.query('UPDATE verification_codes SET attempts=attempts+1 WHERE id=$1',[row.code_id]);
    if(digest(value)!==row.code_hash){await client.query('COMMIT');return res.status(400).json({error:'code_incorrect'})}
    await authAttempts.reset('verify-email',email);
    await client.query('UPDATE users SET verified=true WHERE id=$1',[row.id]);
    await client.query('UPDATE verification_codes SET used_at=now() WHERE id=$1',[row.code_id]);
    await client.query('COMMIT');
    res.json({message:'compte_valide'});
  }catch(error){
    if(client)await client.query('ROLLBACK').catch(()=>{});
    throw error;
  }finally{client?.release()}
});

app.post('/api/auth/password-reset/request',passwordRecoveryLimit,accountLimit('email',5,'password-reset-request'),async(req,res)=>{
  const email=String(req.body.email||'').trim().toLowerCase();
  const response={message:'si_compte_verifie_code_envoye'};
  if(!email.includes('@'))return res.json(response);
  let client;
  try{
    const user=await pool.query('SELECT id FROM users WHERE email=$1 AND verified=true',[email]);
    if(!user.rowCount||(!process.env.SMTP_HOST&&process.env.NODE_ENV==='production'))return res.json(response);
    client=await pool.connect();
    await client.query('BEGIN');
    await client.query('UPDATE verification_codes SET used_at=now() WHERE user_id=$1 AND purpose=$2 AND used_at IS NULL',[user.rows[0].id,'password_reset']);
    const verificationCode=code();
    await client.query('INSERT INTO verification_codes(user_id,purpose,code_hash,expires_at) VALUES($1,$2,$3,now()+interval \'15 minutes\')',[user.rows[0].id,'password_reset',digest(verificationCode)]);
    const developmentCode=await sendCodeEmail(email,verificationCode,{subject:'Réinitialisation du mot de passe Mathable',title:'Réinitialisez votre mot de passe',message:'Utilisez ce code pour choisir un nouveau mot de passe. Il expire dans 15 minutes.'});
    await client.query('COMMIT');
    res.json({...response,...(developmentCode?{developmentCode:verificationCode}:{})});
  }catch(error){
    if(client)await client.query('ROLLBACK').catch(()=>{});
    console.error('Demande de réinitialisation impossible:',error.message);
    res.json(response);
  }finally{client?.release()}
});

app.post('/api/auth/password-reset/confirm',passwordRecoveryLimit,accountLimit('email',5,'password-reset'),async(req,res)=>{
  const email=String(req.body.email||'').trim().toLowerCase();
  const verificationCode=String(req.body.code||'');
  const password=String(req.body.password||'');
  if(!email.includes('@')||!validResetCode(verificationCode)||!validPassword(password))return res.status(400).json({error:'reinitialisation_invalide'});
  let client;
  try{
    client=await pool.connect();
    await client.query('BEGIN');
    const result=await client.query(`SELECT u.id,vc.id code_id,vc.code_hash,vc.attempts FROM users u JOIN verification_codes vc ON vc.user_id=u.id
      WHERE u.email=$1 AND u.verified=true AND vc.purpose='password_reset' AND vc.used_at IS NULL AND vc.expires_at>now()
      ORDER BY vc.id DESC LIMIT 1 FOR UPDATE OF vc`,[email]);
    if(!result.rowCount||result.rows[0].attempts>=5){await client.query('ROLLBACK');return res.status(400).json({error:'code_expire_ou_bloque'})}
    const row=result.rows[0];
    await client.query('UPDATE verification_codes SET attempts=attempts+1 WHERE id=$1',[row.code_id]);
    if(digest(verificationCode)!==row.code_hash){await client.query('COMMIT');return res.status(400).json({error:'code_incorrect'})}
    await authAttempts.reset('password-reset',email);
    const passwordHash=await hashPassword(password);
    await client.query('UPDATE users SET password_hash=$1 WHERE id=$2',[passwordHash,row.id]);
    await client.query('UPDATE verification_codes SET used_at=now() WHERE user_id=$1 AND purpose=$2 AND used_at IS NULL',[row.id,'password_reset']);
    await client.query('DELETE FROM auth_sessions WHERE user_id=$1',[row.id]);
    await client.query('COMMIT');
    for(const [id,user] of sessions)if(user.id===row.id)sessions.delete(id);
    io.to(`user:${row.id}`).disconnectSockets(true);
    res.json({message:'mot_de_passe_modifie'});
  }catch(error){
    if(client)await client.query('ROLLBACK').catch(()=>{});
    console.error('Confirmation de réinitialisation impossible:',error.message);
    res.status(503).json({error:'base_indisponible'});
  }finally{client?.release()}
});

app.post('/api/auth/login',authenticationLimit,accountLimit('email',10,'login-email'),async(req,res)=>{
  const email=String(req.body.email||'').trim().toLowerCase();
  const result=await pool.query('SELECT * FROM users WHERE email=$1',[email]);
  if(!result.rowCount||!result.rows[0].verified||!(await verifyPassword(String(req.body.password||''),result.rows[0].password_hash)))return res.status(401).json({error:'identifiants_invalides'});
  await authAttempts.reset('login-email',email);
  const rememberMe=req.body.remember==='on'||req.body.remember===true;
  const {id:sessionId,expiresAt}=issueSessionCookie(res,rememberMe);
  const sessionExpiresAt=rememberMe?expiresAt:new Date(Date.now()+2*60*60*1000);
  const user={id:result.rows[0].id,email,username:result.rows[0].username,expiresAt:sessionExpiresAt.getTime()};
  try{
    await pool.query('INSERT INTO auth_sessions(session_hash,user_id,expires_at) VALUES($1,$2,$3) ON CONFLICT(session_hash) DO UPDATE SET user_id=EXCLUDED.user_id,expires_at=EXCLUDED.expires_at',[digest(sessionId),user.id,sessionExpiresAt]);
  }catch(error){
    res.setHeader('Set-Cookie',`mathable_session=; Max-Age=0; HttpOnly; SameSite=Lax; Path=/; ${process.env.NODE_ENV==='production'?'Secure;':''}`);
    throw error;
  }
  cacheSession(sessionId,user);
  res.json({email,username:result.rows[0].username});
});

app.post('/api/auth/logout',async(req,res)=>{
  const id=sessionId(req);
  if(id){
    try{
      await pool.query('DELETE FROM auth_sessions WHERE session_hash=$1',[digest(id)]);
      sessions.delete(id);
      io.to(`session:${digest(id)}`).disconnectSockets(true);
    }catch(error){
      console.error('Suppression de session impossible:',error.message);
      return res.status(503).json({error:'base_indisponible'});
    }
  }
  res.setHeader('Set-Cookie',`mathable_session=; Max-Age=0; HttpOnly; SameSite=Lax; Path=/; ${process.env.NODE_ENV==='production'?'Secure;':''}`);
  res.json({ok:true});
});

async function notifyGameCreated({gameId,createdBy}){
  const result=await pool.query(`SELECT g.code,g.mode,gp.user_id,u.email,u.username FROM games g
    JOIN game_players gp ON gp.game_id=g.id JOIN users u ON u.id=gp.user_id
    WHERE g.id=$1 ORDER BY gp.seat`,[gameId]);
  if(result.rowCount!==2)return;
  const creator=result.rows.find(player=>player.user_id===createdBy);
  const recipient=result.rows.find(player=>player.user_id!==createdBy);
  if(!creator||!recipient)return;
  await sendBrandedEmail({to:recipient.email,subject:'Nouvelle partie Mathable',title:'Vous êtes invité à jouer',message:`${creator.username} a créé une partie et vous attend sur Mathable.`,details:[['Partie',result.rows[0].code],['Mode',result.rows[0].mode==='turn'?'Tour par tour':'Simultané']]});
}
async function notifyTurn({gameId,userId}){
  const result=await pool.query(`SELECT g.code,g.state->'board' AS board,u.email,u.username,opponent.username AS opponent FROM games g
    JOIN game_players gp ON gp.game_id=g.id AND gp.user_id=$2
    JOIN users u ON u.id=gp.user_id
    JOIN game_players other ON other.game_id=g.id AND other.user_id<>gp.user_id
    JOIN users opponent ON opponent.id=other.user_id
    WHERE g.id=$1 AND g.mode='turn' AND g.state->>'active'=gp.seat::TEXT AND (g.state->>'gameOver') IS DISTINCT FROM 'true'`,[gameId,userId]);
  if(!result.rowCount)return;
  const player=result.rows[0];
  await sendBrandedEmail({to:player.email,subject:'À votre tour de jouer sur Mathable',title:'C’est à votre tour',message:`${player.opponent} a terminé son tour. Connectez-vous à Mathable pour jouer.`,details:[['Partie',player.code]],inlineImage:{filename:'plateau-mathable.png',content:renderBoardPng(player.board),contentType:'image/png',cid:'mathable-board'}});
}
async function notifyGameEvent({gameId,state,event,requesterSeat}){
  const result=await pool.query('SELECT gp.seat,u.email,u.username FROM game_players gp JOIN users u ON u.id=gp.user_id WHERE gp.game_id=$1 ORDER BY gp.seat',[gameId]);
  if(result.rowCount!==2)return;
  const players=result.rows;
  if(event==='abandon-request'){
    const requester=players[requesterSeat],recipient=players[1-requesterSeat];
    await sendBrandedEmail({to:recipient.email,subject:'Demande de fin de partie Mathable',title:'Votre adversaire souhaite terminer la partie',message:`${requester.username} vous a envoyé une demande de fin de partie. Connectez-vous à Mathable pour l’accepter ou la refuser.`,details:[['Partie',state.code]]});
    return;
  }
  if(event==='abandon-declined'){
    const requester=players[requesterSeat];
    await sendBrandedEmail({to:requester.email,subject:'Demande de fin de partie refusée',title:'Demande de fin de partie refusée',message:`${players[1-requesterSeat].username} a refusé votre demande. La partie continue.`,details:[['Partie',state.code]]});
    return;
  }
  const scores=state.scores;
  const resultLabel=scores[0]===scores[1]?'Match nul':`${players[scores[0]>scores[1]?0:1].username} remporte la partie`;
  const message=state.abandoned?`La partie s’est terminée d’un commun accord. ${resultLabel}.`:`${resultLabel}.`;
  await Promise.all(players.map((player,index)=>sendBrandedEmail({to:player.email,subject:'Résultat de votre partie Mathable',title:'Partie terminée',message,details:[['Votre score',scores[index]],['Score de '+players[1-index].username,scores[1-index]],['Résultat',resultLabel],['Partie',state.code]]})));
}

app.get('/api/problems/progress',auth,async(req,res)=>{
  const result=await pool.query(`SELECT puzzle_date,attempts,solved_count,best_score,current_score,moves,completed_at,started_at,updated_at
    FROM daily_problem_progress WHERE user_id=$1 ORDER BY puzzle_date DESC LIMIT 366`,[req.user.id]);
  const today=new Date().toISOString().slice(0,10);
  const history=result.rows.map(row=>({...row,puzzle_date:new Date(row.puzzle_date).toISOString().slice(0,10)}));
  const todayProgress=history.find(row=>row.puzzle_date===today)||null;
  const streak=history.filter(row=>row.solved_count>0).map(row=>row.puzzle_date).sort().reverse();
  let currentStreak=0;
  let expected=today;
  if(!streak.includes(today))expected=new Date(Date.now()-86400000).toISOString().slice(0,10);
  for(const solvedDate of streak){
    if(solvedDate!==expected)break;
    currentStreak++;
    expected=new Date(Date.parse(`${expected}T00:00:00Z`)-86400000).toISOString().slice(0,10);
  }
  res.json({today:todayProgress,history,stats:{solvedDays:history.filter(row=>row.solved_count>0).length,totalAttempts:history.reduce((total,row)=>total+row.attempts,0),currentStreak}});
});

app.put('/api/problems/progress/:date',auth,async(req,res)=>{
  const puzzleDate=String(req.params.date||'');
  const moves=Array.isArray(req.body?.moves)?req.body.moves:null;
  const progress=validateDailyProgress(puzzleDate,moves);
  if(!progress.ok)return res.status(400).json({error:progress.error});
  if(req.body?.solved===true&&!progress.solved)return res.status(400).json({error:'progression_incomplete'});
  const reset=req.body?.reset===true;
  const newAttempt=req.body?.newAttempt===true;
  if(reset&&(!progress.ok||progress.moves.length!==0))return res.status(400).json({error:'progression_invalide'});
  try{
    const result=await pool.query(`INSERT INTO daily_problem_progress(user_id,puzzle_date,attempts,solved_count,best_score,current_score,moves,completed_at,updated_at)
      VALUES($1,$2,1,$3,CASE WHEN $3=1 THEN $4 ELSE 0 END,$5,$6::jsonb,CASE WHEN $3=1 THEN now() ELSE NULL END,now())
      ON CONFLICT(user_id,puzzle_date) DO UPDATE SET
        attempts=daily_problem_progress.attempts+CASE WHEN $8::BOOLEAN AND daily_problem_progress.moves='[]'::jsonb AND daily_problem_progress.solved_count=0 THEN 1 ELSE 0 END,
        solved_count=CASE WHEN $7::BOOLEAN THEN daily_problem_progress.solved_count ELSE daily_problem_progress.solved_count+EXCLUDED.solved_count END,
        best_score=CASE WHEN $7::BOOLEAN THEN daily_problem_progress.best_score ELSE GREATEST(daily_problem_progress.best_score,EXCLUDED.best_score) END,
        current_score=EXCLUDED.current_score,
        moves=EXCLUDED.moves,
        completed_at=CASE WHEN $7::BOOLEAN THEN daily_problem_progress.completed_at WHEN EXCLUDED.solved_count=1 THEN now() ELSE daily_problem_progress.completed_at END,
        started_at=CASE WHEN $8::BOOLEAN THEN now() ELSE daily_problem_progress.started_at END,
        updated_at=now()
      RETURNING puzzle_date,attempts,solved_count,best_score,current_score,moves,completed_at,started_at,updated_at`,[req.user.id,puzzleDate,progress.solved?1:0,progress.score,progress.score,JSON.stringify(progress.moves),reset,newAttempt]);
    res.json({...result.rows[0],puzzle_date:puzzleDate,solved:progress.solved,remaining:progress.remaining});
  }catch(error){
    console.error('Enregistrement de progression quotidienne impossible:',error.message);
    res.status(503).json({error:'base_indisponible'});
  }
});

registerSocialApi(app,{pool,auth,notifyGameCreated});
app.get('/api/health',(req,res)=>res.json({ok:true,bag:makeBag().length}));
app.use((error,req,res,next)=>{
  console.error('Erreur de requête:',error.message);
  if(res.headersSent)return next(error);
  if(error.type==='entity.parse.failed'||error.type==='entity.too.large')return res.status(error.status||400).json({error:'requete_invalide'});
  res.status(error.status>=400&&error.status<500?error.status:500).json({error:error.status>=400&&error.status<500?'requete_invalide':'requete_impossible'});
});
registerGameSockets(io,{pool,sessions,resolveSession,notifyTurn,notifyGameEvent});

async function boot(){
  try{await runMigrations(pool)}catch(error){
    console.error('Migration PostgreSQL impossible:',error.message);
    await pool.end().catch(()=>{});
    process.exitCode=1;
    return;
  }
  await pool.query('DELETE FROM auth_sessions WHERE expires_at<=now()').catch(error=>console.error('Nettoyage de sessions impossible:',error.message));
  const sessionCleanup=setInterval(()=>pool.query('DELETE FROM auth_sessions WHERE expires_at<=now()').catch(error=>console.error('Nettoyage de sessions impossible:',error.message)),60*60*1000);
  sessionCleanup.unref();
  const accountAttemptCleanup=setInterval(()=>authAttempts.cleanup().catch(error=>console.error('Nettoyage des tentatives impossible:',error.message)),60*1000);
  accountAttemptCleanup.unref();
  const ipLimitCleanup=setInterval(()=>pool.query('DELETE FROM ip_rate_limits WHERE reset_at<=now()').catch(error=>console.error('Nettoyage des limites IP impossible:',error.message)),60*1000);
  ipLimitCleanup.unref();
  const port=Number(process.env.PORT||3000);
  server.listen(port,()=>console.log(`Mathable écoute sur ${port}`));
}
boot();
