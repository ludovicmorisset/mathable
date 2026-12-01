# Signaler une vulnérabilité

Merci de ne pas publier de détails exploitables dans une issue publique.

Pour signaler un problème de sécurité, utilisez **Report a vulnerability** dans l’onglet **Security** du dépôt GitHub afin de créer un avis de sécurité privé. Incluez si possible :

- les versions et composants concernés ;
- les étapes de reproduction et l’impact observé ;
- une proposition de correction ou une mesure d’atténuation, si vous en avez une.

N’incluez pas de mots de passe, jetons, adresses e-mail réelles, données de comptes, journaux ou sauvegardes contenant des données personnelles.

Les correctifs de sécurité qui changent le schéma PostgreSQL doivent ajouter une nouvelle migration numérotée dans `server/migrations/`. Ne modifiez pas une migration déjà appliquée sur une instance en service.
