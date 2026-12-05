# Réservation de stage pour le compte assistant (noyau, non raccordé)

Les écrans et API de demande, attribution et réception du chèque sont strictement locaux aux émulateurs et fermés sur les déploiements. La production reste en lecture seule. La collection `assistant-demandes-stage` n'est pas accessible côté client (règles par défaut). Le test écrit uniquement dans un projet Firebase fictif. Il n'envoie ni e-mail, ni lien de paiement, ni demande de paiement.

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

## Demande explicite du foyer

Le premier parcours ne peut partir que d'un compte famille dont Firebase a vérifié l'adresse. L'identifiant de la fiche vient du jeton, jamais du formulaire. Le serveur fixe un seul cavalier directement rattaché au foyer, le titre du stage, chaque date et horaire acceptés, le prix TTC et la version des conditions d'annulation acceptée. L'intention « demander l'inscription » est distincte d'une question. Le dépôt ne réserve rien. Une demande identique encore ouverte est reconnue, même si les jours arrivent dans un autre ordre. Elle peut être retirée par le même foyer avant réservation et devient inutilisable après 24 h. La réservation refuse une fiche fusionnée, un profil changé, un changement de planning ou une demande retirée. Les accès délégués (grands-parents, etc.), les mails et le règlement en ligne restent hors de ce premier parcours. Un dossier fermé ou une correction complexe passe au bureau ; aucun réarmement automatique.

## Nécessaire avant activation

- Afficher l’état et le retrait après rechargement, arbitrer le chevauchement avec le panier ordinaire et préparer la validation des opérations d’écriture avant un éventuel déploiement. Un mail, une demande de prix ou une adresse d'expéditeur n'est pas une autorisation d'inscription. Informer le bureau quand il faut arbitrer, sans donner de données familiales au compte assistant hors de la demande autorisée. Décider du chemin pour les activités avec niveau ou texte libre, du paiement à l'approche du stage et du trajet de paiement utilisable par le bureau.
- Vérifier le traitement d'une pro forma dédiée par la gestion et l'encaissement. La purge relit le créneau dans une transaction et contrôle la commande liée. Avant d'ouvrir les écritures, raccorder les contrôles côté serveur à tous les chemins de règlement admissibles, garantir une session de paiement idempotente et bornée par la retenue (y compris les paiements en vol), propager un échec de confirmation avant tout e-mail et définir la prise en charge manuelle des exceptions. Ne pas traiter la vérification ponctuelle comme une garantie qu’une session de paiement externe a expiré. Examiner les autres outils historiques qui remplacent la liste complète.
- Vérifier le parcours complet sur une démo et obtenir un accord distinct pour ouvrir les écritures. Ne jamais tester avec une demande, un paiement ou un cavalier réel.

Les commandes de ce pilote ne peuvent pas lancer un règlement CAWL, ni ouvrir ou réutiliser un lien de paiement existant. Ce refus est volontaire tant que la valeur et l'effet de `sessionTimeout` ne sont pas vérifiés sur le contrat de test du club et que la gestion du paiement en vol n'est pas terminée. La documentation Worldline directe décrit une durée par défaut et la possibilité de la configurer ; elle n'atteste pas du comportement de la configuration CAWL de ce club.

## Atelier de démonstration isolé

La démo inclut trois écrans fictifs : **Famille** (confirmer les deux jours et les conditions, ou retirer la demande), **Assistant** (prendre uniquement les places autorisées) et **Bureau** (vérifier le dossier et simuler la réception physique d'un chèque sans envoyer à la banque). Le bureau peut simuler un changement d'horaire après la réservation ou la révocation de l'assistant. Cet atelier autonome n'envoie rien et n'apparaît pas sur le site.

Avec la CLI Firebase et ses émulateurs installés :

```sh
env -i PATH="$PATH" HOME="$HOME" NEXT_PUBLIC_FIREBASE_PROJECT_ID=demo-club-assistant \
  firebase emulators:exec --config firebase.assistant-emulator.json \
  --project demo-club-assistant --only firestore,auth \
  "node --import tsx scripts/demo/assistant-stages.ts"
```

Ouvrir ensuite **http://127.0.0.1:18187** sur le même ordinateur. Pour tester ces écrans sans lancer le site, remplacer la dernière commande par `node --import tsx --test tests/integration/assistant-stages-demo.test.ts`. Un Chromium Playwright est requis, ou indiquer un exécutable local avec `ASSISTANT_DEMO_CHROMIUM`. Les contrôles interdisent tout démarrage avec un projet autre que `demo-club-assistant`, des émulateurs ailleurs qu'en loopback ou des clés Firebase réelles.

## Réception d'un chèque au bureau (simulation)

Ce parcours ne passe pas par la déclaration de paiement habituelle de la famille : elle peut créer une deuxième commande et déclencher un message. L'annonce d'un chèque ne marque rien payé. Dans l'atelier isolé, seul le compte gestionnaire fictif, vérifié côté serveur, peut attester la réception physique. La référence du reçu est stable par pro forma ; une répétition identique renvoie l'issue enregistrée. Un clic concurrent ou une interruption ne peut ni doubler la ligne du journal ni confirmer un seul jour. Le montant réellement réceptionné et l'écriture signée, la trace et les deux confirmations (le cas échéant) sont inscrits dans la même transaction.

Si le montant diffère ou si une date est expirée, modifiée ou plus disponible, on conserve le reçu réel à examiner, sans reprendre automatiquement une place et sans e-mail. Ceci ne signifie pas que le chèque a été remis ou crédité par la banque. Les chemins ordinaires côté client ne peuvent pas écrire une déclaration ou une ligne d'encaissement pour une commande assistant.

Avant d'ouvrir la production, il reste à valider le raccord local de Paiements → Déclarations pour le futur déploiement, définir la reprise des cas à vérifier et tester les écritures concurrentes avec les autres chemins du journal et les clôtures. Examiner aussi les routes de modification qui utilisent l'Admin SDK (acompte, annulation et recalage notamment) pour empêcher un traitement ordinaire d'une commande assistant. Aucun de ces parcours d'écriture n'est accessible sur un déploiement dans ce brouillon.

### Raccord local à l'onglet Paiements → Déclarations

Le vrai écran admin affiche le bloc **Chèques des stages gérés par l'assistant** uniquement lorsque Next tourne en développement sur les émulateurs de la démo. L'API est fermée sur tout déploiement, y compris si un des réglages de démo y est ajouté par erreur. Pour rejouer avec les comptes fictifs, lancer le test de l'écran :

```sh
env -i PATH="$PATH" HOME="$HOME" NEXT_PUBLIC_FIREBASE_PROJECT_ID=demo-club-assistant \
  firebase emulators:exec --config firebase.assistant-emulator.json \
  --project demo-club-assistant --only firestore,auth \
  "node --import tsx --test tests/integration/assistant-cheques-paiements.test.ts"
```

Le test lance Next sur `127.0.0.1:18185`, connecte une famille fictive dans l’écran de réservation puis un compte bureau fictif dans Paiements → Déclarations, et vérifie le journal et les places. L’appel à la prise de place est encore lancé par le test, pas par l’interface assistant du site. Il faut un navigateur Chromium Playwright (ou passer `ASSISTANT_DEMO_CHROMIUM` avec un exécutable local). Pas de mise en production ni de tiers destinataire.

### Montant du devis et heure limite

Le noyau calcule maintenant le devis côté serveur avant que le foyer n'accepte les dates et le montant. Il recalcule ce même tarif à l'acceptation et à la réservation. Un stage partiel ouvert à la journée utilise le prix journalier multiplié par les jours choisis, sans plancher ni remise ; une semaine complète utilise son tarif configuré. Si la configuration est incohérente, si l'inscription est fermée ou s'il existe un antécédent familial qui pourrait ouvrir une remise sur la semaine, aucun montant automatique n'est proposé : le bureau vérifie.

Ce pilote attend le **chèque du montant total**, pas un acompte de 30 €. La retenue expire au plus tard au début de la première séance sélectionnée, dans le fuseau Europe/Paris, même si les sept jours ne sont pas écoulés. Le bureau voit l'échéance exacte. Un chèque réellement reçu à partir de cette échéance reste au journal avec un dossier à vérifier, sans inscription rétroactive.

### Raccord local à l’espace famille

Dans la liste des stages de l’espace famille, le pilote local propose un devis serveur pour les jours sélectionnés et un seul cavalier du foyer. Il présente le prix total, les heures et les conditions d’annulation avant toute demande. Le bouton de confirmation ne crée ni place ni commande et n’envoie pas de message. Le retrait est possible du même écran tant que l’assistant n’a pas traité la demande ; il rend la demande inutilisable. Une demande identique réessayée avant traitement ne crée pas de doublon. Aucun bouton ni endpoint fonctionnel pour ce flux sur le site en ligne.

### Attribution des places dans l’espace assistant

Dans l’atelier Next local, Paramètres → Accès assistant permet d’accorder et de retirer explicitement l’attribution de places sans modifier la lecture. Chaque changement est inscrit au journal. Le droit est absent par défaut et le compte assistant ne peut pas se l’accorder. L’espace assistant n’affiche que le stage, les horaires et le prix, pas les noms ni les coordonnées. L’attribution utilise la transaction existante, qui relit le droit et la demande ; un bouton resté ouvert avant révocation est bloqué par le serveur. Les places sont retenues, pas confirmées. La confirmation attend l’enregistrement de la réception du chèque complet au bureau. La réservation et le reçu restent inchangés si le droit est retiré après une attribution déjà validée.

### Coexistence avec les écrans habituels

Dans **Mes factures**, les commandes par chèque du pilote ont un suivi distinct : chèque intégral et échéance de Paris, dossier à vérifier, échéance dépassée ou inscription confirmée. Aucune action de carte, de bon cadeau, de déclaration ordinaire ou d’annulation ordinaire ne s’y affiche. Après rechargement de la page des stages, le même foyer peut retrouver et retirer sa demande encore ouverte en resélectionnant le même cavalier et les mêmes jours. Si des places ont été retenues, demander au bureau de les annuler ; aucun retrait par le circuit classique.

Le serveur refuse l’annulation ordinaire, l’application d’un bon cadeau (famille ou caisse), le recalage de la commande et la notification d’acompte pour le pilote, avant toute écriture et avant tout envoi. Le suivi déduit l’expiration de la date déjà enregistrée, même si la purge n’a pas changé la commande. L’atelier couvre ces refus et l’état des places et du bon. Restent à vérifier avant ouverture le traitement comptable des corrections et des clôtures, l’édition de la facture après chèque et le chemin de retrait ou d’exception après attribution.

### Facture du chèque intégral

Seul le chèque conforme qui permet de confirmer tous les jours produit une facture. Le numéro provient du compteur de facturation partagé (année de Paris), dans la même transaction que l'audit, le reçu et les places confirmées. La commande conserve les coordonnées et lignes utilisées pour le PDF. La famille télécharge la facture depuis Mes factures ; le serveur n'utilise ni le numéro, ni la date, ni le montant fournis par le navigateur pour cette commande. Aucun document définitif pour un reçu à vérifier, et aucun nouveau numéro lors d’un rejeu. Ne pas émettre de facture sur les anciens dossiers fictifs issus de versions du pilote sans numéro : ils doivent être contrôlés au bureau, pas réparés silencieusement.

L'export Factur-X est explicitement indisponible pour ces commandes dans ce brouillon. Il ne faut pas produire pour la même pièce un XML basé sur une autre date ou la fiche client courante. Il reste à raccorder et valider cet export si nécessaire, et à contrôler la coexistence des écritures et les clôtures dans le journal commun avant mise en service.

### Caisse et clôture, atelier isolé

Sur un journal fictif neuf, le document technique `assistant-journal-technique/caisse` avec `actif: true` et `position: 0` permet au chèque de stage et aux écritures habituelles prises en charge (caisse, helper serveur, panier par avoir) d'utiliser le même verrou Firestore. Le même commit crée la ligne, stocke son empreinte et avance la tête ; les dates rétroactives ne changent pas l'ordre d'écriture. Les règles n'autorisent plus les créations directes du navigateur dans ce mode. Ne jamais créer ce document sur une base existante : la reprise d'un journal historique n'est pas implémentée.

La clôture locale relit les lignes du jour de Paris au moment du scellement, refuse un aperçu dont les lignes ont changé et refuse une deuxième clôture. Les chèques et les autres écritures passant par l'atelier refusent une date déjà clôturée. Le compte assistant n'a ni la caisse ni la clôture. Un chèque physique refusé reste à traiter par le bureau sans créer de facture ni confirmer des places ; le pilote ne choisit pas une autre date à la place du gestionnaire.

Ce contrôle n'est pas une validation comptable du journal réel. Avant toute mise en service : recenser les producteurs et corrections hors des chemins testés, vérifier les types et métadonnées de caisse, auditer la reprise de la chaîne historique et définir le traitement d'un chèque reçu après clôture. Aucune clôture réelle ni modification de données historiques n'a été effectuée.

### Lecture de l’historique et simulation d’un débit carte déjà attesté

Le vérificateur relit l’ensemble avant de filtrer la période affichée : l’historique reste dans son ordre de lecture par date et les nouvelles lignes suivent leur position d’ajout. Le dernier reçu historique signé peut servir de repère de reprise si le segment vérifié ne présente pas d’anomalie. Un repère décrit l’état lu et ne migre rien. L’atelier de caisse refuse toujours d’écrire sur un journal qui n’a pas été initialisé et audité.

Un refus d’inscription au journal n’annule jamais un débit déjà exécuté par la banque. Un test local simule un débit carte déjà attesté, sans appel au prestataire. Si la date est clôturée, l’atelier conserve un seul dossier dédié de rapprochement, avec la référence externe et le montant, sans rouvrir ni marquer la commande payée hors du journal. Un même débit peut être rejoué sans nouvelle ligne ni nouveau dossier. Ce noyau de test n’est raccordé ni aux retours carte réels ni au prélèvement automatique. Il reste à raccorder et valider le blocage côté relances/paiement, la récupération après erreur de journal et le traitement manuel du dossier avant toute mise en service d’un journal commun.
