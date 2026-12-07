# Diagnostic de reprise autonome

Ce brouillon repose sur main et ne touche ni aux inscriptions de stages,
ni aux paiements, ni aux clôtures, ni aux règles de la base. Il ne contient
aucun code du brouillon d'inscription. Le projet de démo est fictif et
n’accepte aucune clé en service. Le diagnostic réel est réservé au
déploiement Vercel de production sur le domaine officiel du club, sans
émulateur, pour le projet Firebase attendu. Les aperçus restent fermés.

Point d’entrée : Comptabilité → Export FEC → Contrôler le journal en
lecture seule. Gestionnaire vérifié uniquement ; refus des comptes
assistant, familles et comptes non vérifiés. Une seule lecture du journal
projeté et aucun résultat tronqué. Les contrôles portent sur les empreintes
et les liens et retournent des agrégats mensuels ; pas d’export, de donnée
client, de modification ou d’autorisation de reprendre le journal.
L’original de toute écriture sans empreinte est préservé.

Test local : lancer les émulateurs Firebase dans le projet fictif avec
`firebase.diagnostic-emulator.json`, puis
`node --import tsx --test tests/integration/diagnostic-reprise-seul.test.ts`
dans `firebase emulators:exec --project demo-club-assistant --only auth,firestore`.
Le test lance le serveur de développement sur 127.0.0.1:18185. Avec un
Chromium local, renseigner `ASSISTANT_DEMO_CHROMIUM`. Pour toute future
proposition de mise en service : examen de sécurité, accord explicite et
validation du seul diagnostic. Ne pas élargir les droits d’inscription.

## Comparaison des commandes (proposition séparée)

Depuis la même page, la comparaison isolée prend le mois **de la commande**
(heure de Paris), mais peut retrouver un lien dans n’importe quel mois
du journal stocké. Elle ne s’appuie pas sur les lignes reconstituées de
l’écran paiements. Les commandes et les écritures sont projetées dans une
seule transaction en lecture seule, au maximum 5 000 par ensemble ; aucun
résultat partiel. Le total « déclaré payé » ne réutilise jamais le montant
facturé comme substitut. Ce rapprochement ne tranche pas les règlements
groupés, les imports ou les paiements justifiés ailleurs. Il ne valide ni
le FEC ni le solde d’une commande, et n’autorise aucune inscription.

Testé uniquement avec des données fictives ; déploiement séparé sur accord.
