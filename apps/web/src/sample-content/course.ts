import { strToU8, zipSync } from "fflate";

import { LINUX_TRAINING } from "./academy";
import { EXAMPLE_NOTE, required } from "./build";
import { drawImage } from "./images";
import type { SampleContext, SampleDocument, SampleItem } from "./loader";
import { h2, lessonBlock, ol, p, richText, typography, ul } from "./text";

/**
 * A complete online course: three modules, nine lessons, a drawing and an archive to download. Everything runs in
 * QEMU, so that a learner needs no board. The platform has no quiz: the last lesson asks questions, then explains
 * the answers.
 */
type Node = Parameters<typeof richText>[number];

const code = (
  language: "c" | "bash" | "makefile" | "devicetree" | "text",
  text: string,
  filename?: string,
) => lessonBlock("code", { language, code: text, ...(filename === undefined ? {} : { filename }) });
const callout = (kind: "info" | "tip" | "warning", text: string) =>
  lessonBlock("callout", { kind, text });

const HELLO_C = `#include <stdio.h>
#include <sys/utsname.h>

int main(void)
{
    struct utsname machine;

    if (uname(&machine) != 0) {
        perror("uname");
        return 1;
    }
    printf("Bonjour depuis %s (%s)\\n", machine.sysname, machine.machine);
    return 0;
}
`;

const HELLO_MAKEFILE = `CROSS_COMPILE ?= aarch64-linux-gnu-
CC := $(CROSS_COMPILE)gcc
CFLAGS := -Wall -Wextra -O2 -static

bonjour: bonjour.c
\t$(CC) $(CFLAGS) -o $@ $<

.PHONY: clean
clean:
\trm -f bonjour
`;

type Files = { drawing: number; archive: number };
type LessonText = { title: string; content: (files: Files) => Node[] };

const OUTLINE: { title: string; lessons: LessonText[] }[] = [
  {
    title: "Découvrir",
    lessons: [
      {
        title: "Bienvenue dans le cours",
        content: () => [
          p(
            "Dans ce cours, vous allez construire un système Linux complet, le démarrer et y lancer votre propre programme. Aucune carte n’est nécessaire : tout se passe dans une machine simulée.",
          ),
          h2("Ce que vous saurez faire"),
          ul(
            "expliquer ce qui se passe entre la mise sous tension et l’invite de commande ;",
            "compiler un programme pour un autre processeur que le vôtre ;",
            "produire votre propre image système avec Buildroot.",
          ),
          h2("Ce qu’il vous faut"),
          ul(
            "un ordinateur sous Linux, ou une machine virtuelle Linux ;",
            "une dizaine de gigaoctets libres ;",
            "un peu de patience : la première compilation est longue.",
          ),
          callout(
            "tip",
            "Gardez un fichier de notes ouvert. Écrire une commande avec ses propres mots aide à la retenir.",
          ),
          p(`*${EXAMPLE_NOTE}*`),
        ],
      },
      {
        title: "Qu’est-ce que Linux embarqué ?",
        content: () => [
          p(
            "Un système embarqué est un ordinateur qui se fait oublier : il pilote une machine, un appareil ou un véhicule. Quand il doit communiquer, stocker des données ou afficher une interface, Linux est souvent un bon choix.",
          ),
          h2("Linux ou microcontrôleur ?"),
          p(
            "Un microcontrôleur démarre en quelques millisecondes et consomme très peu, mais sa mémoire se compte souvent en kilooctets. Linux demande un processeur plus puissant et plusieurs mégaoctets de mémoire. En échange, il apporte le réseau, les systèmes de fichiers et des milliers de logiciels.",
          ),
          h2("Trois différences avec votre ordinateur"),
          ol(
            "Le système est **construit pour un seul usage** : on n’y met que le nécessaire.",
            "Il est **préparé sur une autre machine**, plus rapide.",
            "Il doit **redémarrer seul**, même après une coupure de courant.",
          ),
          callout(
            "info",
            "Une « distribution » comme Debian est faite pour tout le monde. Un système embarqué est fait pour un produit.",
          ),
        ],
      },
      {
        title: "De la mise sous tension à l’invite de commande",
        content: ({ drawing }) => [
          p("Quatre programmes se passent le relais au démarrage. Chacun prépare le suivant."),
          lessonBlock("figure", {
            file: drawing,
            alt: "Quatre étapes reliées par des flèches, marquées de un à quatre points",
            caption:
              "Un point : la mémoire morte. Deux : le chargeur. Trois : le noyau. Quatre : les programmes.",
          }),
          ol(
            "**La mémoire morte du processeur** cherche un chargeur sur le stockage. Elle est écrite en usine.",
            "**Le chargeur de démarrage**, souvent U-Boot, prépare la mémoire et y copie le noyau.",
            "**Le noyau Linux** découvre le matériel, puis monte le système de fichiers racine.",
            "**Le premier programme**, `init`, lance tous les autres.",
          ),
          h2("Observer un démarrage"),
          p("Le noyau garde le journal de tout ce qu’il a fait. Sur n’importe quel Linux :"),
          code("bash", "sudo dmesg | head -n 20"),
          callout(
            "tip",
            "Quand un système ne démarre plus, cherchez la dernière ligne affichée : elle dit lequel des quatre s’est arrêté.",
          ),
        ],
      },
    ],
  },
  {
    title: "Construire",
    lessons: [
      {
        title: "La compilation croisée",
        content: ({ archive }) => [
          p(
            "Votre ordinateur et la machine cible n’ont pas le même processeur : ils ne comprennent pas les mêmes instructions. Un **compilateur croisé** tourne sur le premier et produit un programme pour le second.",
          ),
          h2("Installer les outils"),
          p("Sous Debian ou Ubuntu :"),
          code("bash", "sudo apt install gcc-aarch64-linux-gnu qemu-user make"),
          h2("Écrire le programme"),
          code("c", HELLO_C, "bonjour.c"),
          code("makefile", HELLO_MAKEFILE, "Makefile"),
          lessonBlock("resource", { file: archive, label: "Télécharger les deux fichiers" }),
          h2("Compiler et vérifier"),
          code("bash", "make\nfile bonjour\nqemu-aarch64 ./bonjour"),
          p(
            "La commande `file` doit annoncer un programme pour « ARM aarch64 ». La dernière ligne l’exécute dans un processeur simulé, qui répond :",
          ),
          code("text", "Bonjour depuis Linux (aarch64)"),
          callout(
            "warning",
            "Dans un Makefile, la ligne de commande commence par une tabulation, jamais par des espaces.",
          ),
        ],
      },
      {
        title: "Une image complète avec Buildroot",
        content: () => [
          p(
            "Buildroot télécharge et compile tout ce qui compose le système : le compilateur, le noyau, la bibliothèque C et les commandes de base. Il part d’une configuration et produit une image.",
          ),
          h2("Choisir une configuration"),
          p(
            "Téléchargez la version stable depuis le site du projet, puis placez-vous dans son dossier. Nous utilisons la configuration prévue pour la machine simulée :",
          ),
          code("bash", "make qemu_aarch64_virt_defconfig\nmake"),
          callout(
            "info",
            "La première compilation dure souvent de trente minutes à plus d’une heure. Les suivantes seront bien plus courtes.",
          ),
          h2("Démarrer la machine"),
          code("bash", "./output/images/start-qemu.sh"),
          p(
            "Le journal du noyau défile, puis une invite apparaît. Connectez-vous avec le nom `root`, sans mot de passe, et regardez autour de vous :",
          ),
          code("bash", "uname -a\nls /\nfree"),
          p("Pour arrêter proprement la machine, tapez `poweroff`."),
          callout(
            "warning",
            "Un compte sans mot de passe convient à un exercice, jamais à un produit. L’option existe dans le menu « System configuration ».",
          ),
        ],
      },
      {
        title: "Ajouter son programme à l’image",
        content: () => [
          p(
            "Buildroot peut copier un dossier entier par-dessus le système qu’il vient de construire. C’est la façon la plus simple d’ajouter ses propres fichiers.",
          ),
          h2("Préparer le dossier"),
          code(
            "bash",
            "mkdir -p ../ajouts/usr/bin ../ajouts/etc/init.d\ncp ../bonjour/bonjour ../ajouts/usr/bin/",
          ),
          h2("Lancer le programme au démarrage"),
          p(
            "Les scripts du dossier `/etc/init.d` dont le nom commence par `S` sont lancés dans l’ordre.",
          ),
          code(
            "bash",
            '#!/bin/sh\n\ncase "$1" in\n  start)\n    /usr/bin/bonjour > /dev/console\n    ;;\nesac\n',
            "ajouts/etc/init.d/S99bonjour",
          ),
          code("bash", "chmod +x ../ajouts/etc/init.d/S99bonjour"),
          h2("Indiquer le dossier à Buildroot"),
          p(
            "Ouvrez `make menuconfig`, puis « System configuration », et écrivez `../ajouts` dans « Root filesystem overlay directories ». Reconstruisez l’image :",
          ),
          code("bash", "make\n./output/images/start-qemu.sh"),
          p("Votre message apparaît juste avant l’invite de connexion."),
        ],
      },
    ],
  },
  {
    title: "Aller plus loin",
    lessons: [
      {
        title: "Décrire le matériel avec le Device Tree",
        content: () => [
          p(
            "Le noyau ne peut pas deviner ce qui est soudé sur une carte. Le **Device Tree** le lui décrit : quels composants, à quelles adresses, reliés à quelles broches.",
          ),
          h2("Un exemple : une LED"),
          code(
            "devicetree",
            '#include <dt-bindings/gpio/gpio.h>\n\n/ {\n    leds {\n        compatible = "gpio-leds";\n\n        led-activite {\n            label = "activite";\n            gpios = <&gpio0 5 GPIO_ACTIVE_HIGH>;\n            linux,default-trigger = "heartbeat";\n        };\n    };\n};',
            "extrait.dts",
          ),
          ul(
            "`compatible` désigne le pilote à utiliser.",
            "`gpios` donne le contrôleur, le numéro de la broche et le sens.",
            "`linux,default-trigger` fait battre la LED comme un cœur, sans une ligne de programme.",
          ),
          h2("Et depuis une application ?"),
          p("Une fois la LED décrite, le noyau la présente comme un simple fichier :"),
          code(
            "bash",
            "echo none > /sys/class/leds/activite/trigger\necho 1 > /sys/class/leds/activite/brightness",
          ),
          callout(
            "info",
            "La machine simulée n’a pas cette LED : cet extrait est à lire, puis à adapter le jour où vous aurez une carte.",
          ),
        ],
      },
      {
        title: "Trouver une panne au démarrage",
        content: () => [
          p("Une panne au démarrage impressionne, mais elle se cherche toujours de la même façon."),
          h2("La méthode"),
          ol(
            "Lire la **dernière ligne** affichée, puis remonter jusqu’à la première erreur.",
            "Trouver l’étape concernée : chargeur, noyau ou programmes.",
            "Ne changer **qu’une seule chose** à la fois.",
            "Noter ce qui a été essayé.",
          ),
          h2("Trois messages fréquents"),
          ul(
            "« Unable to mount root fs » : le noyau ne trouve pas le système de fichiers racine. Vérifiez l’option `root=` et le pilote du stockage.",
            "« No working init found » : le système de fichiers est là, mais aucun premier programme ne se lance. Souvent, il est compilé pour un autre processeur.",
            "« not found » alors que le fichier existe : il manque la bibliothèque dont le programme a besoin.",
          ),
          callout(
            "tip",
            "Ajoutez « ignore_loglevel » aux options du noyau pour afficher tous ses messages.",
          ),
        ],
      },
      {
        title: "Vérifiez vos connaissances",
        content: () => [
          p("Répondez d’abord de mémoire, sur une feuille. Les réponses sont plus bas."),
          h2("Les questions"),
          ol(
            "Quel programme charge le noyau en mémoire ?",
            "Pourquoi utilise-t-on un compilateur croisé ?",
            "Quelle commande indique pour quel processeur un programme est compilé ?",
            "À quoi sert le Device Tree ?",
            "Le noyau affiche « No working init found ». Que vérifiez-vous en premier ?",
          ),
          h2("Les réponses"),
          ol(
            "**Le chargeur de démarrage**, souvent U-Boot. La mémoire morte du processeur, elle, charge le chargeur.",
            "**Parce que l’ordinateur et la cible n’ont pas le même processeur.** Un programme compilé pour l’un ne s’exécute pas sur l’autre.",
            "**La commande** `file`.",
            "**À décrire le matériel au noyau** : composants, adresses et broches.",
            "**Que le premier programme existe et qu’il est compilé pour le bon processeur.**",
          ),
          h2("Votre résultat"),
          ul(
            "Quatre ou cinq bonnes réponses : vous êtes prêt pour la formation en présentiel.",
            "Deux ou trois : relisez les leçons concernées, puis réessayez demain.",
            "Moins de deux : reprenez le module « Découvrir », sans vous presser.",
          ),
          callout(
            "tip",
            "Expliquer le démarrage à quelqu’un d’autre est le meilleur des exercices.",
          ),
        ],
      },
    ],
  },
];

async function createCourse(context: SampleContext): Promise<SampleDocument[]> {
  const { payload, req, tenant } = context;
  const options = { req, overrideAccess: true, depth: 0 } as const;
  const { id: course } = await payload.create({
    collection: "courses",
    data: typography({
      title: "Premiers pas avec Linux embarqué",
      summary:
        "Construire un système Linux, le démarrer dans une machine simulée et y lancer son propre programme. Cours d’exemple.",
      training: required(context, `training:${LINUX_TRAINING}`),
      tenant,
    }),
    draft: true,
    ...options,
  });
  const documents: SampleDocument[] = [{ collection: "courses", id: course }];

  const upload = async (file: Awaited<ReturnType<typeof drawImage>>): Promise<number> => {
    const { id } = await payload.create({
      collection: "course-files",
      data: { course, tenant },
      file,
      ...options,
    });
    documents.push({ collection: "course-files", id });
    return id;
  };
  const archive = Buffer.from(
    zipSync(
      { "bonjour/bonjour.c": strToU8(HELLO_C), "bonjour/Makefile": strToU8(HELLO_MAKEFILE) },
      { mtime: context.today },
    ),
  );
  const files: Files = {
    drawing: await upload(await drawImage("cours-demarrage")),
    archive: await upload({
      data: archive,
      mimetype: "application/zip",
      name: "exemple-bonjour.zip",
      size: archive.length,
    }),
  };

  for (const { title, lessons } of OUTLINE) {
    const { id: module } = await payload.create({
      collection: "modules",
      data: { title: typography(title), course, tenant },
      draft: true,
      ...options,
    });
    documents.push({ collection: "modules", id: module });
    for (const lesson of lessons) {
      const { id } = await payload.create({
        collection: "lessons",
        data: {
          title: typography(lesson.title),
          module,
          content: typography(richText(...lesson.content(files))),
          tenant,
        },
        draft: true,
        ...options,
      });
      documents.push({ collection: "lessons", id });
    }
  }
  // Publishes its modules and lessons too, after the same checks as in the admin.
  await payload.update({
    collection: "courses",
    id: course,
    data: { _status: "published" },
    ...options,
  });
  // The publication writes its own line in the course's review log.
  const log = await payload.find({
    collection: "course-reviews",
    where: { course: { equals: course } },
    pagination: false,
    ...options,
  });
  documents.push(...log.docs.map(({ id }) => ({ collection: "course-reviews" as const, id })));
  return documents;
}

export const ONLINE_COURSE: SampleItem = {
  key: "course:premiers-pas-linux-embarque",
  label: "Cours en ligne « Premiers pas avec Linux embarqué »",
  site: "upwilling",
  needs: [`training:${LINUX_TRAINING}`],
  create: createCourse,
};
