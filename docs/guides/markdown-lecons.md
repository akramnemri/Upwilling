# Écrire une leçon en Markdown

Pour les formateurs et formatrices. Vous pouvez écrire une leçon dans votre éditeur habituel, puis l’importer.
Un exemple complet, à copier : [exemple-lecon.md](exemple-lecon.md).
Tout le reste, de la connexion à la publication : [Préparer un cours en ligne](trainer.md).

## Importer

1. Ajoutez d’abord les images et documents de la leçon dans « Fichiers de cours », dans le bon cours.
2. Ouvrez la leçon. Si elle est nouvelle, donnez-lui un titre et un module, puis enregistrez-la.
3. Dans la colonne de droite, « Importer du Markdown », choisissez votre fichier `.md`. Il est seulement vérifié.
4. Lisez les remarques : chacune donne la ligne du fichier. Corrigez et recommencez si besoin.
5. « Remplacer le contenu » : la leçon change, **en brouillon**. Les apprenants ne voient rien avant la publication du cours.

L’ancien contenu reste dans « Versions ».

## Les formes à utiliser

| Pour | Écrivez |
|---|---|
| Le titre de la leçon | `# Titre`, une seule fois, en haut. Sans lui, le titre ne change pas |
| Un intertitre | `## Partie` ou `### Sous-partie` |
| Gras, italique, code | `**gras**`, `*italique*`, `` `code` `` |
| Un nouveau paragraphe | une ligne vide |
| Un retour à la ligne | `\` à la fin de la ligne |
| Une liste | `- point` ou `1. étape` ; deux ou trois espaces devant pour une liste dans la liste |
| Un lien | `[texte](https://…)` ; pour un nouvel onglet : `[texte](https://… "Nouvel onglet")` |
| Une citation | `> texte` |
| Du code | ` ```c title="main.c" `, le code, puis ` ``` ` |
| Un encadré | `> [!NOTE]`, `> [!TIP]` ou `> [!WARNING]`, puis `> texte` sur la ligne suivante |
| Une image | `![description](schema.png "Légende")`, seule dans son paragraphe |
| Un fichier à télécharger | `[texte du lien](sujet.pdf)`, seul dans son paragraphe |
| Une vidéo | `[titre](https://www.youtube.com/watch?v=… "Vidéo")`, seule dans son paragraphe |
| L’emplacement VLAB (pas encore disponible) | `> [!VLAB]`, puis `> titre` |

- **Langages du code :** `c`, `cpp`, `python`, `bash`, `makefile`, `devicetree`, `text`.
- **Description d’une image :** obligatoire pour publier. Elle remplace l’image pour qui ne la voit pas.
- **Images et fichiers :** seul le nom compte, pas le dossier.

## Ce qui est refusé

Le fichier entier est refusé, et la leçon ne change pas, s’il contient :

- du code HTML (`<b>`, `<!-- … -->`). Pour montrer `<stdio.h>` ou `vector<int>`, mettez-le entre accents graves ;
- un lien qui n’est ni une adresse web, ni une adresse e-mail, ni un numéro de téléphone, ni un fichier ;
- plus de 100 Ko de texte, ou un texte qui n’est pas en UTF-8.

## Ce qui est adapté, et signalé

| Dans le fichier | Dans la leçon |
|---|---|
| Fichier absent du cours | Bloc à compléter : choisissez le fichier dans la leçon. Sinon, le cours ne peut pas être publié |
| Tableau | Gardé tel quel dans un bloc de code |
| Code ou image dans une liste | Placé entre deux parties de la liste, qui garde ses numéros |
| Titre de niveau 4 ou plus | Niveau 3 |
| Trait de séparation `---` | Retiré |
| Texte barré, case à cocher, note de bas de page, formule | Gardé comme du texte ordinaire |
