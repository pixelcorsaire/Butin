# Butin

*Une application Pixel Corsaire.*

Application personnelle de suivi des dépenses, mensuel et annuel.
Elle fonctionne sur ordinateur et sur téléphone (PWA installable), **hors ligne d'abord** :
tout est enregistré sur l'appareil, puis synchronisé avec Supabase quand c'est possible.

Coût : **0 €** (Supabase Free + Vercel Hobby).

## Lancer en local

```powershell
npm install
npm run dev
```

Puis ouvrir http://localhost:5173. Sans configuration Supabase, l'application marche en mode **local uniquement**.

## Activer la synchronisation PC / téléphone (Supabase)

1. Crée un compte sur https://supabase.com, puis un projet (offre **Free**, région Europe).
2. **SQL Editor > New query** : colle le contenu de `supabase/schema.sql` puis clique sur **Run**.
3. **Authentication > Users > Add user > Create new user** : ton e-mail et un mot de passe, coche **Auto Confirm User**.
4. **Authentication > Sign In / Providers** : désactive **Allow new users to sign up** (personne d'autre ne pourra créer de compte).
5. **Project Settings > API** : copie l'URL du projet et la clé **anon / publishable**.
6. Copie `.env.example` en `.env` et colle ces deux valeurs.
7. Relance `npm run dev`, va dans **Réglages** et connecte-toi.

> La clé « anon » est faite pour être publique : la sécurité est assurée par les règles RLS
> du script SQL (chacun ne voit que ses propres données). Ne mets **jamais** la clé `service_role` dans l'application.

### Si le projet Supabase est mis en pause

Après 7 jours sans activité, Supabase met le projet gratuit en pause. L'application continue de fonctionner
normalement : les saisies restent sur l'appareil (« X en attente » en haut à droite).
Pour relancer : tableau de bord Supabase > ton projet > **Restore project**. La synchro reprend toute seule.

## Mettre en ligne (Vercel)

1. Mets le dossier sur un dépôt GitHub (privé, c'est possible).
2. Sur https://vercel.com, **Add New > Project**, importe le dépôt (Vercel détecte Vite tout seul).
3. Dans **Environment Variables**, ajoute `VITE_SUPABASE_URL` et `VITE_SUPABASE_ANON_KEY`.
4. **Deploy**. Tu obtiens une adresse en `https://….vercel.app`.

## Installer sur le téléphone

- **Android (Chrome)** : ouvre l'adresse, menu ⋮ > **Installer l'application**.
- **iPhone (Safari)** : ouvre l'adresse, bouton Partager > **Sur l'écran d'accueil**.
- **PC (Chrome / Edge)** : icône d'installation dans la barre d'adresse.

## Fonctionnalités (V1)

- Saisie rapide dépense / revenu : montant, catégorie, date, moyen de paiement, note.
- **Mois** : revenus, dépenses, solde, taux d'épargne, comparaison avec le mois précédent et l'an dernier,
  prélèvements à venir, reste à vivre, estimation de fin de mois, répartition par catégorie, budgets.
- **Opérations** : liste par jour, recherche, filtres, modification et suppression.
- **Année** : graphiques mois par mois, épargne mensuelle, comparaison avec la même période de l'année précédente,
  faits marquants, détail et évolution par catégorie, revenus par catégorie, moyens de paiement.
- **Récurrents** : loyer, abonnements, salaire… générés automatiquement chaque mois ou tous les X jours (ex. toutes les 4 semaines), avec leur coût annuel.
- **Réglages** : catégories et budgets mensuels, export CSV (Excel), sauvegarde et restauration JSON, synchro.

## Structure

| Fichier | Rôle |
|---|---|
| `src/db.ts` | Base locale (IndexedDB via Dexie), types, catégories par défaut |
| `src/data.ts` | Lecture/écriture, génération des récurrents, calculs |
| `src/sync.ts` | Synchronisation Supabase (la modification la plus récente gagne) |
| `src/pages/*` | Les 5 écrans |
| `supabase/schema.sql` | Tables et sécurité côté Supabase |
