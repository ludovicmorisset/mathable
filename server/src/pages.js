import path from 'node:path';

export const pageAliases=Object.freeze({
  '/': 'index.html',
  '/accueil': 'index.html',
  '/solo': 'game.html',
  '/jeu': 'game.html',
  '/compte': 'account.html',
  '/amis': 'account.html',
  '/duel': 'account.html',
  '/partie': 'online.html',
  '/problemes': 'daily.html',
  '/probleme': 'daily.html',
  '/problemes-du-jour': 'daily.html',
  '/solo.html': 'game.html',
  '/compte.html': 'account.html',
  '/duel.html': 'account.html',
  '/partie.html': 'online.html',
  '/problemes.html': 'daily.html'
});

export const protectedProblemPaths=Object.freeze(['/daily.html','/problemes','/probleme','/problemes-du-jour','/problemes.html']);
const protectedProblemPathSet=new Set(protectedProblemPaths);

function isProblemPath(pathname){
  if(pathname.startsWith('/api/'))return false;
  let normalizedPath;
  try{
    normalizedPath=path.posix.normalize(decodeURIComponent(pathname));
    while(normalizedPath.includes('%'))normalizedPath=path.posix.normalize(decodeURIComponent(normalizedPath));
  }catch{return true}
  if(normalizedPath.startsWith('/api/'))return false;
  if(normalizedPath.startsWith('/problemes/'))return true;
  return protectedProblemPathSet.has(normalizedPath)||normalizedPath==='/problemes.js'||normalizedPath==='/daily.js'||normalizedPath==='/daily-problems.js';
}

export function createDailyPageGuard({resolveSession,sessionId}){
  return async(req,res,next)=>{
    if(!isProblemPath(req.path))return next();
    if(!resolveSession||!sessionId){res.status(503).send('Authentification des problèmes indisponible.');return;}
    try{
      const user=await resolveSession(sessionId(req),{refresh:true});
      if(!user){
        if(req.method==='GET'||req.method==='HEAD')res.redirect(302,`/duel?intent=problemes&retour=${encodeURIComponent(req.originalUrl||req.url||'/problemes')}`);
        else res.status(401).json({error:'authentification_requise'});
        return;
      }
      req.user=user;
      next();
    }catch(error){
      console.error('Validation de session pour les problèmes impossible:',error.message);
      res.status(503).send('Service temporairement indisponible. Réessayez plus tard.');
    }
  };
}

export function registerPageRoutes(app,publicDirectory,{resolveSession,sessionId,staticMiddleware}={}){
  app.use(createDailyPageGuard({resolveSession,sessionId}));
  for(const [route,file] of Object.entries(pageAliases)){
    const handler=(req,res)=>res.sendFile(path.join(publicDirectory,file));
    app.get(route,handler);
  }
  if(staticMiddleware)app.use(staticMiddleware);
  app.get('/partie/:code',(req,res)=>res.sendFile(path.join(publicDirectory,'online.html')));
}
