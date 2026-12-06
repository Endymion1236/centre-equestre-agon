# Diagnostic des liens de caisse en lecture seule

Le bouton se trouve dans Comptabilité → Export FEC → Contrôle d’intégrité.
Il n’exporte pas le FEC et ne lance pas de clôture. Il complète le contrôle
des empreintes existant sans le modifier.

* Un écart au tri est une différence avec le précédent signé dans l’ordre
  des dates. Il se classe entre précédent présent ailleurs, référence
  introuvable ou absence de précédent renseigné.
* Les références introuvables dans tout le journal incluent le premier
  maillon dans l’ordre des dates (que la comparaison historique ignore).
* Un parent peut être partagé et une empreinte peut être répétée ; les
  compteurs sont des signaux non exclusifs hors de la classification du tri.
  Une référence non résolue ne démontre ni une suppression ni sa cause.
* La projection serveur ne lit que les dates et les liens d’empreintes ;
  la réponse ne renvoie que des compteurs. Elle ne contient ni nom, ni
  montant, ni référence d’écriture, ni empreinte. Seul un admin peut la
  demander, et la réponse n’est pas mise en cache. Pas de date de début ou de
  journal tronqué. Au-delà de 10 000 lignes, aucun rapport n’est rendu.

Ce résultat ne prouve pas l’intégrité du contenu, ne choisit pas de point de
reprise et ne doit pas servir à réécrire des lignes ou à ouvrir le pilote.

Validation sur émulateurs Auth et Firestore, projet fictif uniquement :
`tests/unit/diagnostic-liens-caisse.test.ts` et
`tests/integration/diagnostic-liens-caisse.test.ts`.
