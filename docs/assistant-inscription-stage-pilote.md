# Réservation de stage pour le compte assistant (noyau, non raccordé)

Les modules d'inscription et de contrôle de règlement n'ont aucun appelant HTTP. La production reste en lecture seule. La collection `assistant-demandes-stage` n'est pas accessible côté client (règles par défaut). Le test écrit uniquement dans un projet Firebase fictif. Il n'envoie ni e-mail, ni lien de paiement, ni demande de paiement.

Le périmètre pilote est un stage ordinaire, un cavalier, une demande explicite qualifiée côté serveur et un prix déjà convenu. Le droit d'inscription est distinct. Une même transaction tient toutes les places, écrit une pro forma dédiée, un reçu pour le rejeu et une trace. Aucun résultat de réussite en cas de jour complet, de chevauchement, de priorité d'attente concurrente ou de tarif différent. Un rejeu renvoie la même commande si les places sont encore tenues ; il ne recrée pas une commande expirée ou modifiée.

## Rejouer les tests locaux

```sh
env -i PATH="$PATH" HOME="$HOME" NEXT_PUBLIC_FIREBASE_PROJECT_ID=demo-club-assistant \
  firebase emulators:exec --config firebase.assistant-emulator.json \
  --project demo-club-assistant --only firestore,auth \
  "node --import tsx --test tests/integration/assistant-inscription-stage.test.ts"
```

## Contrôle de règlement

Le noyau relit dans Firestore la commande, la demande attestée et tous ses jours : famille authentifiée identique, montant exact, références liées, aucune place disparue ni expirée. Il ne crée ni session de paiement, ni encaissement. La confirmation interne ne s'applique qu'après un règlement intégral déjà constaté, dans une transaction qui confirme tous les jours ensemble ou aucun, sans recréation de place. Un paiement partiel ou un dossier expiré après règlement nécessite un traitement au bureau ; la purge ne valide pas toute seule un jour d'un stage assistant. Les références et le marqueur de commande assistant sont réservés au serveur dans les règles de ce brouillon.

## Nécessaire avant activation

- Raccorder la qualification de la demande à une source attestée côté serveur (pas à une déclaration de l'appelant). Ajouter un droit en écriture désactivé par défaut, révocable par le gestionnaire. Décider du chemin pour les activités avec niveau ou texte libre, du paiement à l'approche du stage et du trajet de paiement utilisable par le bureau.
- Vérifier le traitement d'une pro forma dédiée par la gestion et l'encaissement. La purge relit le créneau dans une transaction et contrôle la commande liée. Avant d'ouvrir les écritures, raccorder les contrôles côté serveur à tous les chemins de règlement admissibles, garantir une session de paiement idempotente et bornée par la retenue (y compris les paiements en vol), propager un échec de confirmation avant tout e-mail et définir la prise en charge manuelle des exceptions. Ne pas traiter la vérification ponctuelle comme une garantie qu’une session de paiement externe a expiré. Examiner les autres outils historiques qui remplacent la liste complète.
- Vérifier le parcours complet sur une démo et obtenir un accord distinct pour ouvrir les écritures. Ne jamais tester avec une demande, un paiement ou un cavalier réel.

Les commandes de ce pilote ne peuvent pas lancer un règlement CAWL, ni ouvrir ou réutiliser un lien de paiement existant. Ce refus est volontaire tant que la valeur et l'effet de `sessionTimeout` ne sont pas vérifiés sur le contrat de test du club et que la gestion du paiement en vol n'est pas terminée. La documentation Worldline directe décrit une durée par défaut et la possibilité de la configurer ; elle n'atteste pas du comportement de la configuration CAWL de ce club.
