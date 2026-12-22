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

export function registerPageRoutes(app,publicDirectory){
  for(const [route,file] of Object.entries(pageAliases)){
    app.get(route,(req,res)=>res.sendFile(path.join(publicDirectory,file)));
  }
  app.get('/partie/:code',(req,res)=>res.sendFile(path.join(publicDirectory,'online.html')));
}
