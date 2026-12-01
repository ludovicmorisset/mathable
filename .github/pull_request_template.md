## Résumé

<!-- Décrire le changement et son objectif. -->

## Catégorie

- [ ] Correctif
- [ ] Fonctionnalité
- [ ] Sécurité
- [ ] Migration de base de données
- [ ] Documentation / interface

## Vérifications locales

- [ ] `npm test`
- [ ] `npm run lint`
- [ ] `npm run check:html-scripts`
- [ ] `npm audit --audit-level=high`
- [ ] `docker compose --env-file .env.example config --quiet`
- [ ] `docker build -t mathable:pr .` (si le changement touche l’application ou le Dockerfile)

## Déploiement et données

- [ ] Aucune migration requise
- [ ] Migration ajoutée dans `server/migrations/` avec un nouveau numéro
- [ ] Migration relue pour compatibilité avec une base déjà utilisée
- [ ] Plan de sauvegarde / retour arrière documenté si nécessaire
- [ ] Variables d’environnement et documentation mises à jour
- [ ] Aucun secret, jeton, donnée utilisateur ou sauvegarde incluse

## Validation manuelle

<!-- Parcours testé, captures utiles, limitations ou risques connus. -->
