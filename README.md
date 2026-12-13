# Bilans kiné

Appli web hors ligne pour saisir des bilans de kinésithérapie sur iPad ou iPhone et les exporter en PDF.
Les données restent sur l'appareil, chiffrées. Ce dépôt ne doit contenir **que le code** : jamais de sauvegarde, de PDF ni de donnée patient.

## Mettre en ligne avec GitHub Pages

1. Créer un dépôt et y envoyer le contenu de ce dossier.
2. Dans le dépôt : Settings, Pages, « Deploy from a branch », branche `main`, dossier `/ (root)`.
3. Ouvrir l'adresse indiquée dans Safari sur l'iPad.

## Installer sur iPad ou iPhone

1. Dans Safari : Partager, puis « Sur l'écran d'accueil ».
2. Ouvrir l'appli **depuis l'icône**, puis créer le code. Les données de Safari et celles de l'icône sont séparées.

## Pour une collègue

Elle peut utiliser la même adresse (ses données restent sur son appareil), ou faire un « Fork » et activer GitHub Pages.

## À savoir

- Sauvegarder régulièrement (onglet Sauvegarde) et ranger le fichier hors de l'iPad.
- Code perdu : les données ne sont récupérables qu'avec une sauvegarde.
- Un code à 6 chiffres protège contre un accès ordinaire ; garder aussi un code solide sur l'iPad.
- Les formulaires fournis sont des modèles à vérifier et adapter (onglet Réglages).

## Essayer sur un ordinateur

```bash
python3 -m http.server 8765
```

Puis ouvrir http://localhost:8765
