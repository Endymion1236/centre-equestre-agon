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

## À venir

1. **Catégories du championnat** d'après le règlement (couloirs, durée d'une manche,
   passages par équipe, cavaliers et poneys par équipe, âges).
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
