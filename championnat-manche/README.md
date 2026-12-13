# Championnat de la Manche — organisation des concours de Pony Games

Application **à part** de celle du centre équestre (choix de Nicolas du 13/12/2026) : sa
propre base Firebase et son propre site Vercel. Les noms des cavaliers des autres clubs ne
passent jamais par la base du club d'Agon, et l'outil peut être confié au comité
départemental.

## Ce qui est fait

- **Moteur des horaires** (`src/moteur/horaires.ts`, sans dépendance, testé par
  `tests/unit/championnat-horaires.test.ts` de l'application du club) :
  - une **manche** réunit plusieurs équipes d'une même catégorie, côte à côte dans des
    couloirs ; une équipe court `passagesParEquipe` manches ; le nombre de **pistes** se
    règle à chaque concours ;
  - contraintes dures : piste libre, pause du midi, **arrivée du club** (départ au plus tôt +
    trajet + installation), **cavalier et poney jamais à deux endroits** (échauffement
    compris), **repos du poney** entre deux manches, **maximum de manches par poney**, tours
    d'une équipe dans l'ordre ;
  - préférences pesées : **regrouper** les passages d'un club, **libérer tôt les clubs
    éloignés**, finir la journée tôt ;
  - recherche : plusieurs ordres et compositions de manches essayés (tirage reproductible),
    le meilleur score gagne ; `verifierHoraires` contrôle une retouche à la main.

- **Règlement 2026-2027** (`src/moteur/reglement.ts`, transmis le 13/12/2026) : les 14 épreuves
  (Série 5 et Série 4 en découverte indice 3 avec remplaçant ; équipes Poussins à Juniors,
  Club dès 15 ans et Indice 1 tous âges ; paires Poussins 2, BM2, CJC2, indice 1 et élite),
  années de naissance (âge compté en 2027), surclassement de 2 catégories au plus et jamais
  vers le bas, **3 participations** au plus par cavalier et par jour (choix de Nicolas, réglable par concours ; le règlement écrit en dit 2), jamais deux fois la même
  épreuve, indices consécutifs, effectif de chaque équipe (`verifierEngagements`) ; 5 lignes
  par défaut (remorque du COREN), **réglables à chaque concours** selon la place ; jeux minimum (6 en indices 3 et 2, 8 en indice 1 et élite, 5 en
  Série 5) ; tarifs d'engagement (55 € l'équipe, 30 € la paire) et reversement à la finale
  (5 € / 3 €) ; points du championnat (10, 8, 7, 6, 5, 4…).
- **Sessions partagées** : des épreuves d'un même `groupe` courent dans les mêmes manches, chaque
  équipe restant classée dans son épreuve ; chaque club voit le nombre de sessions où il court
  (il y fournit un juge et un placeur, règlement p. 4).
- **Durées validées par Nicolas (13/12/2026)** : 30 min la paire, 45 min l'équipe (indice 1
  compris), 35 min la paire élite ; réglables par concours.
- **À confirmer** : points au-delà de la 9ᵉ place ; les passages « à revoir » du règlement.

## L'application (faite le 13/12/2026)

| Écran | Qui | Ce qu'on y fait |
|---|---|---|
| Connexion (`/connexion`) | tous | lien reçu par email, sans mot de passe |
| Accueil (`/`) | tous | concours à venir et passés ; au tout premier passage, « Créer le championnat » (la personne devient coordinatrice) |
| Coordination (`/admin`) | coordinateurs | clubs (nom, commune → position pour les trajets, adresses des responsables), calendrier (concours + club qui accueille), liste des coordinateurs |
| Concours → Mes équipes | responsables d'un club | équipes et paires du club : épreuve, nom, cavaliers (année de naissance), poneys ; règlement vérifié à chaque frappe ; montant des engagements ; modifiable tant que les engagements sont ouverts |
| Concours → Organisation | club qui accueille, coordinateurs | réglages (pistes, **lignes**, participations max., manches max. par poney, horaires, pause, échauffement, repos, installation), épreuves ouvertes (durée, tours, groupe), trajets (estimés, corrigeables), engagements reçus et leurs alertes, clore/rouvrir, **générer**, retoucher une manche (heure, piste, contrôle aussitôt), enregistrer, **publier**, imprimer |
| Concours → Horaires | tous, une fois publiés | ordre de passage, bilan par club, encadré « Votre club » (arrivée conseillée, manches, juge et placeur à fournir), impression |
| Concours → Ma journée | responsables d'un club, une fois publiés | qui fait quoi à quelle heure, calculé depuis les passages publiés : préparation (30 min, réglable), échauffement, passage ; juge et placeur à nommer pour chaque session (règlement p. 4 : 2 points par jeu perdus sinon), responsable d'échauffement, coach, facteur par passage ; personne attendue à deux endroits signalée ; récapitulatif par personne ; impression. Les noms suivent l'équipe et le tour (`clePassage`, `cleSession`), pas la manche : un nouveau calcul les garde (`src/moteur/journee.ts`, testé par `tests/unit/championnat-journee.test.ts`) |
| Concours → Feuille de table | club qui accueille, coordinateurs | pour chaque session, juge et placeur de chaque club qui y court, « à nommer » en rouge, cases de présence, impression |

Écrans : `src/app/`, `src/components/` (`MesEquipes`, `Organisation`, `TableauHoraires`, `MaJournee`, `FeuilleTable`) ; données :
`src/lib/donnees.ts` ; session : `src/lib/session.tsx`.

**Confidentialité** (`firestore.rules`) : les cavaliers d'un club ne sont lus que par ce club, le
club qui accueille et les coordinateurs ; les horaires publiés ne portent que les noms d'équipes.
Vérifié sur l'émulateur : `npm run test:regles` (32 cas, passent le 13/12/2026, il faut
`firebase-tools` et Java). Parcours complet essayé dans un navigateur sur émulateurs (création,
clubs, concours, saisie d'une équipe, calcul, publication, téléphone).

Limites connues : après une retouche à la main, l'encadré « Votre club » garde les heures
d'arrivée du calcul ; la position d'une commune vient de la Base Adresse Nationale
(api-adresse.data.gouv.fr) — si elle ne répond pas, trajet de 60 min corrigeable à la main.

## Mise en service (à faire par Nicolas, guidé)

1. **Firebase** (console.firebase.google.com) : nouveau projet (ex. `championnat-manche`) ;
   Authentication → Méthode « Adresse e-mail/Lien de connexion » activée ; Firestore créé
   (région `eur3` ou `europe-west9`) ; application Web ajoutée → noter `apiKey`, `authDomain`,
   `projectId`, `appId`.
2. **Règles** : `npx firebase-tools deploy --only firestore --project <id>` depuis ce dossier, ou
   copier `firestore.rules` dans la console (Firestore → Règles → Publier), comme Nicolas le
   13/12/2026. **À refaire à chaque modification du fichier.**
3. **Vercel** : nouveau projet sur le même dépôt, *Root Directory* = `championnat-manche`.
   Les 4 valeurs Firebase (publiques) sont déjà dans `.env.production` : projet
   `championnat-manche-pg`, créé le 13/12/2026, Firestore à Paris, règles collées à la main.
4. Firebase → Authentication → Paramètres → **Domaines autorisés** : ajouter l'adresse Vercel.
5. Ouvrir le site, se connecter, « Créer le championnat » : la première personne devient
   coordinatrice. Puis ajouter les clubs et leurs responsables, et les concours.

## Emails (facultatif)

Publication des horaires, engagement reçu, relance des clubs sans engagement. À activer
dans le projet Vercel du championnat (Settings → Environment Variables), puis redéployer :

- `RESEND_API_KEY` : la clé d'envoi Resend (celle du site du club convient) ;
- `EMAIL_EXPEDITEUR` : par ex. `Championnat de la Manche <championnat@domaine-verifie-chez-resend>`
  (un domaine déjà vérifié dans Resend, comme celui du club).

Sans elles, le site marche et affiche « les emails ne sont pas encore activés ».

## Développement

```bash
npm install
NEXT_PUBLIC_EMULATEURS=1 npx next dev      # avec firebase emulators:start (auth 29099, firestore 28080)
npx tsc --noEmit && npx next build
```
