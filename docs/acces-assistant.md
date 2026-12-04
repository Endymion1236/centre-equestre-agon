# Accès assistant : fondation, non activée

Les routes sont désactivées par défaut. Ne pas activer en production à ce stade. Cette étape traite uniquement la lecture du planning et, avec un droit distinct, les noms des inscrits. Elle ne crée aucun compte ni droit Firebase global. Le rôle n'est pas ajouté à l'espace admin existant.

- Identité : seule une identité neuve et distincte, marquée `assistantDedie: true` côté Auth avant sa première connexion, peut recevoir un accès. Ne pas convertir un compte existant : ses anciens jetons ne porteraient pas le marqueur. L'endpoint ne provisionne jamais cette identité.
- Accès : un administrateur vérifié peut activer ou révoquer. La révocation retire le droit mais ne supprime pas le marqueur de l'identité. Le marqueur ferme les permissions authentifiées directes Firestore et Storage et le helper d'authentification des routes ordinaires. Les informations publiques restent publiques.
- Planning : borné à 14 jours, sans noms par défaut. L'administrateur doit autoriser explicitement `inscritsLecture: true` ; l'appelant doit demander `inclure=inscrits`. Seuls les noms des inscrits sortent, sans identifiant de famille, contact, justificatif ni donnée de paiement.
- L’onglet Paramètres → Accès assistant est masqué par défaut (option de prévisualisation `NEXT_PUBLIC_ASSISTANT_ACCESS_UI_ENABLED=true`). Il relit les droits auprès du serveur à l’ouverture et après chaque geste. Un état non vérifié n’est jamais présenté comme une liste vide.
- Le contrôle, la lecture et la trace serveur sont effectués dans la même transaction. Les collections de droits et de journal restent inaccessibles au navigateur.

## Répétition locale (sans comptes réels)

Depuis un checkout sans fichier d'environnement de production ni accès au projet réel, avec Java, Firebase CLI et les dépendances npm :

```sh
env -i PATH="$PATH" HOME="$HOME" \
  NEXT_PUBLIC_FIREBASE_PROJECT_ID=demo-club-assistant ASSISTANT_ACCESS_ENABLED=true \
  firebase emulators:exec --config firebase.assistant-emulator.json \
  --project demo-club-assistant --only auth,firestore \
  "node --import tsx --test tests/integration/acces-assistant.test.ts"
```

Le test s'arrête si les deux émulateurs et l'identifiant de démonstration local ne sont pas explicitement présents. Il appelle les handlers du planning et de l'administration, et vérifie les règles Firestore via l'API cliente, avec des comptes fictifs. Il valide aussi la lecture de l’état et le retrait après reconnexion de l’administrateur. Il ne valide ni l’interface dans un navigateur ni les règles Storage dans l’émulateur. Ne pas utiliser les suites admin Playwright standard pour cette répétition : elles peuvent utiliser le projet Firebase réel.

## Suite

Avant toute activation réelle : vérifier l'isolation sur les API qui n'utilisent pas le helper commun et tester Storage ; ajouter le provisionnement contrôlé par le propriétaire et valider l’interface d’activation et de révocation dans un navigateur isolé. La recherche d'un cavalier, ses réservations et les inscriptions doivent passer par le parcours métier existant et ses contrôles d'appartenance, d'éligibilité, de capacité, de retenues, de doublons et de chevauchement. Les justificatifs restent hors de ce brouillon. Ne pas appeler ni ouvrir l'API agent d'administration à ce rôle.

## Connexion dédiée (brouillon, flags désactivés par défaut)

`/espace-assistant` est masqué tant que les deux flags ne sont pas actifs. Il
ouvre une session Firebase distincte (isolée de la session famille/admin et
limitée à l’onglet), refuse les identités non dédiées ou non vérifiées et appelle
uniquement l’API de planning. L’API revérifie les droits à chaque lecture.

`provisionnerNouvelleIdentiteAssistant` est une fonction serveur, non exposée par
un endpoint. Elle ne modifie aucun compte existant : l’identité neuve commence
désactivée, sans e-mail vérifié, avec un secret aléatoire non conservé ni
retourné. Elle reçoit le marqueur strict avant d’être rendue accessible. Aucun
droit n’est créé à cette étape. Il reste à raccorder et valider la remise
sécurisée pour la vérification d’adresse et le choix du secret par le
destinataire autorisé. Aucun mot de passe ni lien d’activation dans un journal,
un dépôt ou une conversation. Ne pas activer en production avec ce seul jalon.
