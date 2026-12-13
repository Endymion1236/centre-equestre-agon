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
  vers le bas, 2 participations au plus par cavalier et par jour, jamais deux fois la même
  épreuve, indices consécutifs, effectif de chaque équipe (`verifierEngagements`) ; 5 lignes
  (remorque du COREN) ; jeux minimum (6 en indices 3 et 2, 8 en indice 1 et élite, 5 en
  Série 5) ; tarifs d'engagement (55 € l'équipe, 30 € la paire) et reversement à la finale
  (5 € / 3 €) ; points du championnat (10, 8, 7, 6, 5, 4…).
- **Sessions partagées** : des épreuves d'un même `groupe` courent dans les mêmes manches, chaque
  équipe restant classée dans son épreuve ; chaque club voit le nombre de sessions où il court
  (il y fournit un juge et un placeur, règlement p. 4).
- **À confirmer** : durée d'une manche par épreuve (30 min en paire, 45 min en équipe, 50 min en
  indice 1, 35 min en paire indice 1 et élite, réglables par concours) ; points au-delà de la
  9ᵉ place ; les passages « à revoir » du règlement.

## À venir

1. **Durées des manches** à confirmer avec les organisateurs.
2. **Application** (Next.js + Firebase, dans ce dossier) :
   - *Comptes* : un compte par personne, rattaché à un club ; le comité (ou Nicolas) crée les
     clubs et invite leurs responsables par email.
   - *Clubs* : nom, commune (position lue sur la Base Adresse Nationale), temps de trajet
     calculé vers chaque lieu de concours, corrigeable à la main.
   - *Concours* : date, club qui accueille, pistes, heure de début, pause, catégories ouvertes.
   - *Engagements* : chaque club saisit ses équipes (catégorie, cavaliers, poneys) ; il ne voit
     et ne modifie que les siennes jusqu'à la publication.
   - *Horaires* : le club qui accueille génère, retouche (déplacer une manche, échanger deux
     équipes, avec vérification), puis **publie** ; chaque club voit alors ses horaires
     (heure d'arrivée conseillée, manches, fin) et peut les imprimer.
   - *Règles Firestore* : un club n'écrit que ses engagements ; seul le club hôte écrit les
     horaires de son concours.
3. **Mise en service** : Nicolas crée un projet Firebase et un projet Vercel (dossier racine
   `championnat-manche`), guidé pas à pas.
