# Réservation de stage pour le compte assistant (noyau, non raccordé)

Le module transactionnel n'a aucun appelant HTTP. La production reste en lecture seule. La collection `assistant-demandes-stage` n'est pas accessible côté client (règles par défaut). Le test écrit uniquement dans un projet Firebase fictif. Il n'envoie ni e-mail, ni lien de paiement, ni demande de paiement.

Le périmètre pilote est un stage ordinaire, un cavalier, une demande explicite qualifiée côté serveur et un prix déjà convenu. Le droit d'inscription est distinct. Une même transaction tient toutes les places, écrit une pro forma dédiée, un reçu pour le rejeu et une trace. Aucun résultat de réussite en cas de jour complet, de chevauchement, de priorité d'attente concurrente ou de tarif différent. Un rejeu renvoie la même commande si les places sont encore tenues ; il ne recrée pas une commande expirée ou modifiée.

## Rejouer les tests locaux

```sh
env -i PATH="$PATH" HOME="$HOME" NEXT_PUBLIC_FIREBASE_PROJECT_ID=demo-club-assistant \
  firebase emulators:exec --config firebase.assistant-emulator.json \
  --project demo-club-assistant --only firestore \
  "node --import tsx --test tests/integration/assistant-inscription-stage.test.ts"
```

## Nécessaire avant activation

- Raccorder la qualification de la demande à une source attestée côté serveur (pas à une déclaration de l'appelant). Ajouter un droit en écriture désactivé par défaut, révocable par le gestionnaire. Décider du chemin pour les activités avec niveau ou texte libre, du paiement à l'approche du stage et du trajet de paiement utilisable par le bureau.
- Vérifier le traitement d'une pro forma dédiée par la gestion et l'encaissement. La purge relit le créneau dans une transaction et contrôle la commande liée. Avant d'ouvrir les écritures, empêcher de régler une commande après expiration ou annulation des places, traiter proprement un paiement en vol et faire respecter la référence de commande lors de la confirmation. Examiner les autres outils historiques qui remplacent la liste complète.
- Vérifier le parcours complet sur une démo et obtenir un accord distinct pour ouvrir les écritures. Ne jamais tester avec une demande, un paiement ou un cavalier réel.
