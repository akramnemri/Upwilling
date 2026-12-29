import {
  sampleArticle,
  sampleImage,
  sampleNavigation,
  samplePage,
  sampleSession,
  sampleTraining,
} from "./build";
import type { SampleItem } from "./loader";
import { h2, h3, ol, p, richText, ul } from "./text";

/**
 * Sample content of the academy. Nothing here may pass for a commitment: no figure, partner, certification,
 * testimonial or person, and what the PO decides is marked as an example.
 */
const SITE = "upwilling";

export const LINUX_TRAINING = "linux-embarque-prise-en-main";

const images: SampleItem[] = [
  sampleImage(
    SITE,
    "academie-accueil",
    "Illustration : une fenêtre de code et une carte électronique",
  ),
  sampleImage(
    SITE,
    "academie-carte",
    "Illustration : une carte électronique et son processeur au centre",
  ),
  sampleImage(
    SITE,
    "academie-couches",
    "Illustration : quatre plaques empilées, comme les couches d’un système",
  ),
  sampleImage(
    SITE,
    "academie-temps-reel",
    "Illustration : trois tâches qui se partagent le temps sur une frise",
  ),
  sampleImage(
    SITE,
    "academie-cours",
    "Illustration : une fenêtre de code et une liste d’étapes presque terminée",
  ),
];

const trainings: SampleItem[] = [
  sampleTraining({
    slug: LINUX_TRAINING,
    title: "Linux embarqué : prise en main",
    summary:
      "Construire un système Linux complet pour une carte, le démarrer et y lancer sa propre application.",
    theme: "embeddedLinux",
    level: "beginner",
    format: "onSite",
    durationHours: 21,
    priceExclTaxCents: 150_000,
    objectives: [
      p("À la fin de la formation, vous saurez :"),
      ul(
        "expliquer le rôle du chargeur de démarrage, du noyau et du système de fichiers racine ;",
        "compiler un programme pour une carte depuis votre ordinateur ;",
        "produire une image système avec Buildroot et l’installer ;",
        "lancer votre application au démarrage et lire les journaux du système.",
      ),
    ],
    programme: [
      h3("Jour 1 : de l’alimentation à l’invite de commande"),
      ul(
        "Les composants d’un système Linux embarqué",
        "La chaîne de compilation croisée",
        "Atelier : premier programme exécuté sur la carte",
      ),
      h3("Jour 2 : construire son système"),
      ul(
        "Configurer et compiler le noyau",
        "Le système de fichiers racine et BusyBox",
        "Atelier : une image complète avec Buildroot",
      ),
      h3("Jour 3 : intégrer son application"),
      ul(
        "Décrire le matériel avec le Device Tree",
        "Démarrage automatique et journaux",
        "Atelier : piloter une LED depuis son application",
      ),
    ],
    prerequisites: [
      ul("Être à l’aise avec un terminal Linux", "Savoir lire un programme simple en langage C"),
    ],
  }),
  sampleTraining({
    slug: "yocto-construire-sa-distribution",
    title: "Yocto : construire sa distribution",
    summary:
      "Créer une distribution Linux sur mesure, reproductible et facile à maintenir avec le projet Yocto.",
    theme: "buildSystems",
    level: "intermediate",
    format: "hybrid",
    durationHours: 28,
    priceExclTaxCents: null,
    objectives: [
      p("À la fin de la formation, vous saurez :"),
      ul(
        "organiser un projet Yocto en couches ;",
        "écrire une recette et corriger ses erreurs ;",
        "adapter une image et le support d’une carte ;",
        "préparer un kit de développement pour votre équipe.",
      ),
    ],
    programme: [
      h3("Jour 1 : les bases"),
      ul("Poky, BitBake et les métadonnées", "Première image, exécutée dans QEMU"),
      h3("Jour 2 : les recettes"),
      ul("Écrire une recette", "Modifier une recette existante sans la copier"),
      h3("Jour 3 : le matériel"),
      ul("Créer sa couche", "Machine, noyau et Device Tree"),
      h3("Jour 4 : le quotidien"),
      ul(
        "Partager les fichiers déjà compilés pour gagner du temps",
        "Kit de développement et suivi des licences",
      ),
    ],
    prerequisites: [
      p("Avoir déjà construit un système Linux embarqué, avec Buildroot par exemple."),
    ],
  }),
  sampleTraining({
    slug: "pilotes-noyau-linux",
    title: "Écrire des pilotes pour le noyau Linux",
    summary:
      "Comprendre le modèle de pilotes du noyau et écrire un pilote propre, du module minimal à l’interruption.",
    theme: "embeddedLinux",
    level: "advanced",
    format: "onSite",
    durationHours: 35,
    priceExclTaxCents: null,
    objectives: [
      p("À la fin de la formation, vous saurez :"),
      ul(
        "écrire, charger et mettre au point un module du noyau ;",
        "relier un pilote à sa description dans le Device Tree ;",
        "gérer les interruptions et les accès concurrents ;",
        "choisir le bon sous-système plutôt que tout réécrire.",
      ),
    ],
    programme: [
      ol(
        "Modules, journal du noyau et outils de mise au point",
        "Pilotes de caractères et échanges avec les applications",
        "Bus I²C et SPI, Device Tree",
        "Interruptions, attente et verrous",
        "Projet : le pilote complet d’un capteur",
      ),
    ],
    prerequisites: [
      ul("Bonne pratique du langage C, pointeurs compris", "Première expérience de Linux embarqué"),
    ],
  }),
  sampleTraining({
    slug: "temps-reel-freertos",
    title: "Temps réel avec FreeRTOS",
    summary:
      "Découper une application en tâches, les synchroniser et vérifier qu’elles tiennent leurs délais.",
    theme: "realTime",
    level: "intermediate",
    format: "onSite",
    durationHours: 21,
    priceExclTaxCents: 165_000,
    objectives: [
      p("À la fin de la formation, vous saurez :"),
      ul(
        "répartir un programme en tâches et choisir leurs priorités ;",
        "utiliser les files de messages, les sémaphores et les mutex ;",
        "reconnaître une inversion de priorité et l’éviter ;",
        "mesurer la pile et le temps utilisés par chaque tâche.",
      ),
    ],
    programme: [
      h3("Jour 1 : tâches et ordonnanceur"),
      ul("États d’une tâche, priorités, délais", "Atelier : deux LED, deux rythmes"),
      h3("Jour 2 : communiquer sans se bloquer"),
      ul("Files de messages, sémaphores, mutex", "Interruptions et tâches"),
      h3("Jour 3 : fiabiliser"),
      ul("Mémoire, piles et chien de garde", "Atelier : trouver un interblocage"),
    ],
    prerequisites: [
      p("Savoir programmer un microcontrôleur en langage C : entrées, sorties et interruptions."),
    ],
  }),
  sampleTraining({
    slug: "langage-c-pour-l-embarque",
    title: "Langage C pour l’embarqué",
    summary:
      "Acquérir des bases solides en C et les bonnes habitudes attendues sur un microcontrôleur.",
    theme: "programming",
    level: "beginner",
    format: "remote",
    durationHours: 28,
    priceExclTaxCents: null,
    objectives: [
      p("À la fin de la formation, vous saurez :"),
      ul(
        "écrire un programme C clair, découpé en plusieurs fichiers ;",
        "utiliser les pointeurs et les structures sans crainte ;",
        "manipuler les bits d’un registre ;",
        "tester votre code sur votre ordinateur avant de le porter sur la carte.",
      ),
    ],
    programme: [
      ol(
        "Types, opérateurs et fonctions",
        "Tableaux, pointeurs et structures",
        "Registres, masques et mot-clé « volatile »",
        "Compilation, Makefile et tests",
      ),
    ],
    prerequisites: [p("Avoir déjà écrit quelques programmes, dans n’importe quel langage.")],
  }),
  sampleTraining({
    slug: "cpp-moderne-microcontroleurs",
    title: "C++ moderne sur microcontrôleur",
    summary:
      "Profiter du C++ sans surcoût caché : types sûrs, ressources maîtrisées et code testable.",
    theme: "programming",
    level: "advanced",
    format: "hybrid",
    durationHours: 21,
    priceExclTaxCents: null,
    objectives: [
      p("À la fin de la formation, vous saurez :"),
      ul(
        "choisir les outils du C++ adaptés à une petite mémoire ;",
        "remplacer les macros par des constantes et des types vérifiés ;",
        "libérer chaque ressource au bon moment, sans y penser ;",
        "lire la taille du programme et comprendre d’où elle vient.",
      ),
    ],
    programme: [
      ol(
        "Du C au C++ : ce qui change vraiment",
        "Classes, durée de vie et gestion des ressources",
        "Modèles, constantes et calculs faits à la compilation",
        "Tests unitaires et architecture d’un pilote",
      ),
    ],
    prerequisites: [p("Programmer régulièrement en C ou en C++.")],
  }),
];

const PLACE = "Lieu d’exemple, à préciser";

const sessions: SampleItem[] = [
  sampleSession(LINUX_TRAINING, 4, 3, { location: PLACE, capacity: 8 }),
  sampleSession(LINUX_TRAINING, 12, 3, { location: PLACE, capacity: 8 }),
  sampleSession("temps-reel-freertos", 6, 3, { location: PLACE, capacity: 8 }),
  sampleSession("temps-reel-freertos", 15, 3, { location: PLACE, capacity: 8 }),
  sampleSession("yocto-construire-sa-distribution", 8, 4, { location: PLACE, capacity: 6 }),
  sampleSession("pilotes-noyau-linux", 10, 5, { location: PLACE, capacity: 6 }),
  sampleSession("langage-c-pour-l-embarque", 5, 4, { location: "À distance", capacity: 10 }),
  sampleSession("cpp-moderne-microcontroleurs", 13, 3, { location: PLACE, capacity: 6 }),
];

const articles: SampleItem[] = [
  sampleArticle(SITE, {
    slug: "yocto-ou-buildroot",
    title: "Yocto ou Buildroot : comment choisir ?",
    summary:
      "Les deux outils construisent un système Linux complet. La bonne question n’est pas « lequel est le meilleur ? », mais « combien de temps ce produit va-t-il vivre ? ».",
    image: "academie-couches",
    age: 4,
    featured: true,
    text: [
      p(
        "Buildroot et Yocto partent du même besoin : obtenir, à partir du code source, une image prête à installer sur une carte. Leur philosophie est pourtant très différente.",
      ),
      h2("Buildroot : aller droit au but"),
      p(
        "Une configuration, une commande, une image. L’outil se comprend en une journée et convient très bien à un prototype ou à un produit simple. En contrepartie, un changement important oblige souvent à tout reconstruire.",
      ),
      h2("Yocto : préparer la suite"),
      p(
        "Yocto organise le projet en couches. L’apprentissage est plus long, mais plusieurs produits peuvent partager la même base, et chaque élément se met à jour séparément.",
      ),
      h2("Trois questions pour décider"),
      ol(
        "Avez-vous un seul produit, ou une gamme ?",
        "Devrez-vous le mettre à jour pendant plusieurs années ?",
        "Une personne de l’équipe peut-elle consacrer du temps à l’outil ?",
      ),
      p(
        "Si vous hésitez encore, commencez par Buildroot : ce que vous y apprendrez vous servira aussi avec Yocto.",
      ),
    ],
  }),
  sampleArticle(SITE, {
    slug: "temps-reel-ne-veut-pas-dire-rapide",
    title: "« Temps réel » ne veut pas dire « rapide »",
    summary:
      "Un système temps réel ne va pas forcément vite : il répond toujours à temps. La nuance change la façon d’écrire un programme.",
    image: "academie-temps-reel",
    age: 18,
    text: [
      p(
        "Imaginez deux systèmes. Le premier répond en une milliseconde, sauf une fois sur mille, où il en met cinquante. Le second répond toujours en dix millisecondes. Pour commander un moteur, c’est le second qu’il vous faut.",
      ),
      h2("La régularité avant la vitesse"),
      p(
        "Un système temps réel se juge sur son **pire cas**, pas sur sa moyenne. C’est ce pire cas qu’il faut mesurer, puis garantir.",
      ),
      h2("Ce que cela change dans le code"),
      ul(
        "Une tâche urgente reçoit une priorité plus haute, et reste courte.",
        "Une interruption fait le strict minimum, puis passe la main.",
        "La mémoire est réservée au démarrage plutôt qu’en cours de route.",
      ),
      p(
        "Avant de changer de processeur, dessinez donc la frise de vos tâches : le problème y est souvent visible.",
      ),
    ],
  }),
  sampleArticle(SITE, {
    slug: "choisir-sa-premiere-carte",
    title: "Quelle carte pour débuter en Linux embarqué ?",
    summary:
      "Inutile de chercher la plus puissante : une bonne carte pour apprendre est surtout bien documentée. Voici ce qu’il faut regarder avant d’acheter.",
    image: "academie-carte",
    age: 33,
    text: [
      p(
        "La meilleure carte pour débuter est celle dont vous trouverez les réponses facilement. La puissance vient bien après.",
      ),
      h2("Quatre points à vérifier"),
      ul(
        "**Le noyau** : la carte est prise en charge par le noyau Linux officiel, sans version particulière.",
        "**La documentation** : le schéma et le manuel du processeur sont publics.",
        "**La console** : un port série accessible, pour voir le démarrage ligne par ligne.",
        "**Le stockage** : une carte mémoire amovible, qui permet de se tromper sans risque.",
      ),
      h2("Et sans carte ?"),
      p(
        "Vous pouvez commencer dès aujourd’hui avec QEMU, un logiciel libre qui simule une machine complète. C’est d’ailleurs ainsi que commence notre cours en ligne.",
      ),
    ],
  }),
  sampleArticle(SITE, {
    slug: "bien-preparer-sa-formation",
    title: "Bien préparer sa formation : la liste en cinq points",
    summary:
      "Une heure de préparation suffit pour profiter pleinement des ateliers. Notre liste à cocher avant le premier jour.",
    image: "academie-cours",
    age: 47,
    text: [
      p(
        "Les ateliers sont plus agréables quand les bases sont en place. Prenez une heure, la semaine précédente, pour vérifier ces cinq points.",
      ),
      ol(
        "Relisez les prérequis de la formation.",
        "Refaites un petit exercice dans un terminal : créer un dossier, modifier un fichier, lancer un programme.",
        "Notez le problème que vous aimeriez résoudre dans votre travail.",
        "Prévenez votre équipe : une journée sans interruption vaut mieux que deux journées hachées.",
        "Listez vos questions, même les plus simples.",
      ),
      p("Le troisième point est le plus important : c’est lui qui donnera un sens aux exercices."),
    ],
  }),
];

const pages: SampleItem[] = [
  samplePage(SITE, {
    slug: "accueil",
    title: "Accueil",
    seo: {
      title: "UpWilling | Formations en systèmes embarqués et Linux",
      description:
        "Des formations pratiques en Linux embarqué, Yocto, temps réel et langage C : en session, dans votre entreprise ou en ligne.",
    },
    hero: {
      title: "Maîtrisez les systèmes embarqués, une carte à la main",
      lead: "Linux embarqué, Yocto, temps réel, langage C : des formations où l’on construit, où l’on se trompe et où l’on comprend.",
      highlights: ["Ateliers à chaque étape", "Petits groupes", "En session ou en entreprise"],
      actions: [
        ["Voir les formations", "/formations"],
        ["Former vos équipes", "/formation-entreprise"],
      ],
    },
    image: "academie-accueil",
    blocks: [
      {
        blockType: "logoStrip",
        title: "Technologies abordées",
        hideTitle: true,
        background: "muted",
        items: [
          { label: "Linux", icon: "terminal" },
          { label: "Langage C" },
          { label: "C++" },
          { label: "Yocto", icon: "puzzle" },
          { label: "Buildroot" },
          { label: "FreeRTOS", icon: "clock" },
          { label: "Device Tree", icon: "cpu" },
          { label: "Git", icon: "git" },
          { label: "QEMU", icon: "flask" },
        ],
      },
      {
        blockType: "painPoints",
        eyebrow: "Ça vous parle ?",
        title: "On apprend rarement l’embarqué dans de bonnes conditions",
        items: [
          {
            icon: "compass",
            title: "Par où commencer ?",
            text: "Noyau, chargeur, pilotes, compilation croisée : tout arrive en même temps.",
          },
          {
            icon: "puzzle",
            title: "Des exemples qui ne marchent pas",
            text: "Le tutoriel date un peu, la carte est différente, et la soirée y passe.",
          },
          {
            icon: "clock",
            title: "Le projet n’attend pas",
            text: "L’équipe doit livrer et apprend dans l’urgence, un problème après l’autre.",
          },
          {
            icon: "help",
            title: "Personne à qui demander",
            text: "Quand le système ne démarre plus, un regard extérieur change tout.",
          },
        ],
      },
      {
        blockType: "audienceTracks",
        background: "muted",
        eyebrow: "Trois formats",
        title: "Choisissez votre façon d’apprendre",
        tracks: [
          {
            label: "En session",
            title: "Rejoindre un groupe",
            text: "Des sessions ouvertes à tous, à des dates fixées à l’avance.",
            points: [
              { text: "Dates et places affichées en ligne" },
              { text: "Échanges avec d’autres métiers" },
            ],
            button: { label: "Voir les dates", href: "/formations" },
          },
          {
            label: "En entreprise",
            title: "Former votre équipe",
            text: "Un programme adapté à votre produit et à votre calendrier.",
            points: [{ text: "Vos outils, vos exemples" }, { text: "Un devis avant de décider" }],
            button: { label: "Demander un devis", href: "/formation-entreprise" },
          },
          {
            label: "En ligne",
            title: "Avancer à votre rythme",
            text: "Des leçons courtes, à suivre depuis votre espace personnel.",
            points: [
              { text: "Du code à copier et à modifier" },
              { text: "Reprise là où vous vous étiez arrêté" },
            ],
            button: { label: "Nous en parler", href: "/contact" },
          },
        ],
      },
      {
        blockType: "features",
        eyebrow: "Notre approche",
        title: "Comprendre en faisant",
        items: [
          {
            icon: "cpu",
            title: "Du vrai matériel",
            text: "Les notions sont mises en pratique sur une carte, ou sur une machine simulée quand c’est plus simple.",
            wide: true,
          },
          {
            icon: "target",
            title: "Un objectif par atelier",
            text: "Vous savez toujours ce que vous construisez, et pourquoi.",
          },
          {
            icon: "message",
            title: "Le droit de se tromper",
            text: "Lire une erreur s’apprend : nous prenons ce temps.",
          },
          {
            icon: "book",
            title: "Des supports à garder",
            text: "Les exercices et leurs solutions vous restent, pour y revenir plus tard dans votre travail.",
            wide: true,
          },
        ],
      },
      {
        blockType: "steps",
        background: "muted",
        eyebrow: "Pour les entreprises",
        title: "De votre besoin à la formation",
        lead: "Un déroulement d’exemple, à ajuster.",
        steps: [
          {
            title: "Vous décrivez votre besoin",
            text: "Quelques lignes suffisent : le sujet, le nombre de personnes, la période.",
          },
          {
            title: "Nous en parlons",
            text: "Un échange pour connaître le niveau du groupe et votre projet.",
          },
          {
            title: "Vous recevez une proposition",
            text: "Le programme, les dates et le prix, sans engagement.",
            deliverable: "un programme détaillé et un devis",
          },
          {
            title: "La formation a lieu",
            text: "Chez vous ou à distance, avec des ateliers proches de votre produit.",
            deliverable: "les supports et les exercices corrigés",
          },
        ],
      },
      {
        blockType: "faq",
        eyebrow: "Questions fréquentes",
        title: "Avant de vous lancer",
        items: [
          {
            question: "Je débute : par quelle formation commencer ?",
            answer:
              "« Langage C pour l’embarqué » si vous programmez peu, « Linux embarqué : prise en main » si vous êtes déjà à l’aise avec un terminal.",
          },
          {
            question: "Comment réserver une place ?",
            answer:
              "Ouvrez la page de la formation : les prochaines sessions y sont affichées, avec les places disponibles.",
          },
          {
            question: "Peut-on adapter un programme ?",
            answer:
              "Oui, pour une formation en entreprise. Décrivez votre besoin depuis la page « Former vos équipes ».",
          },
          {
            question: "Faut-il acheter du matériel ?",
            answer: "Réponse d’exemple, à compléter selon l’organisation retenue.",
          },
        ],
      },
    ],
  }),
  samplePage(SITE, {
    slug: "a-propos",
    title: "À propos",
    seo: {
      title: "À propos | UpWilling",
      description:
        "UpWilling est un centre de formation consacré aux systèmes embarqués et à Linux.",
    },
    hero: {
      title: "Transmettre un métier, pas seulement un outil",
      lead: "UpWilling est un centre de formation consacré aux systèmes embarqués et à Linux.",
      actions: [["Découvrir notre méthode", "/notre-methode"]],
    },
    image: "academie-cours",
    blocks: [
      {
        blockType: "richText",
        eyebrow: "Notre raison d’être",
        title: "Rendre l’embarqué accessible",
        text: richText(
          p(
            "Les systèmes embarqués sont partout : dans les machines, les véhicules, les appareils de la maison. Ceux qui savent les concevoir sont pourtant peu nombreux, parce que le métier s’apprend difficilement seul.",
          ),
          p(
            "Notre rôle est d’ouvrir la porte : des explications claires, des ateliers concrets, et le temps de poser des questions.",
          ),
        ),
      },
      {
        blockType: "features",
        background: "muted",
        title: "Ce qui nous guide",
        items: [
          {
            icon: "lightbulb",
            title: "La clarté",
            text: "Un mot technique est toujours expliqué avant d’être utilisé.",
          },
          {
            icon: "flask",
            title: "La pratique",
            text: "Une notion est retenue quand on l’a essayée soi-même.",
          },
          {
            icon: "handshake",
            title: "L’honnêteté",
            text: "Nous vous dirons si une formation n’est pas faite pour vous.",
          },
        ],
      },
      {
        blockType: "audienceTracks",
        title: "À compléter par l’équipe",
        lead: "Cette page peut accueillir l’histoire du centre et la présentation de l’équipe.",
        tracks: [
          {
            title: "Notre histoire",
            text: "Emplacement d’exemple : quelques lignes sur la création du centre.",
          },
          {
            title: "Notre équipe",
            text: "Emplacement d’exemple : les profils publiés des formateurs, avec leur accord.",
          },
        ],
      },
    ],
  }),
  samplePage(SITE, {
    slug: "notre-methode",
    title: "Notre méthode",
    seo: {
      title: "Notre méthode | UpWilling",
      description:
        "Une notion, un atelier, un retour : comment se déroule une journée de formation chez UpWilling.",
    },
    hero: {
      title: "Une notion, un atelier, un retour",
      lead: "Chaque demi-journée suit le même rythme : on comprend, on essaie, puis on en parle ensemble.",
      actions: [["Voir les formations", "/formations"]],
    },
    image: "academie-couches",
    blocks: [
      {
        blockType: "steps",
        title: "Une journée type",
        lead: "Un déroulement d’exemple, à ajuster par l’équipe pédagogique.",
        steps: [
          { title: "Le point de départ", text: "Un problème concret, tiré d’un vrai projet." },
          { title: "La notion", text: "Une explication courte, avec un schéma." },
          {
            title: "L’atelier",
            text: "Chacun construit sa solution, à son rythme.",
            deliverable: "un programme qui fonctionne",
          },
          { title: "Le retour", text: "On compare les solutions et on retient l’essentiel." },
        ],
      },
      {
        blockType: "features",
        background: "muted",
        title: "Des ateliers utiles dès le lendemain",
        items: [
          {
            icon: "terminal",
            title: "Vos outils",
            text: "Des logiciels libres, que vous pourrez installer chez vous.",
          },
          {
            icon: "git",
            title: "Vos fichiers",
            text: "Les exercices sont rangés comme un vrai projet.",
          },
          {
            icon: "check",
            title: "Vos repères",
            text: "Un résumé par atelier, pour retrouver une commande en un instant.",
          },
        ],
      },
      {
        blockType: "faq",
        title: "Questions sur le déroulement",
        items: [
          {
            question: "Et si je vais moins vite que le groupe ?",
            answer:
              "Chaque atelier a une partie essentielle et des prolongements : tout le monde termine l’essentiel.",
          },
          {
            question: "Comment se passe une formation à distance ?",
            answer:
              "Réponse d’exemple, à compléter : outils utilisés, horaires et rythme des pauses.",
          },
        ],
      },
    ],
  }),
];

const navigation = sampleNavigation(SITE, {
  items: [
    ["Formations", "/formations"],
    ["Entreprises", "/formation-entreprise"],
    ["Notre méthode", "/notre-methode"],
    ["Actualités", "/actualites"],
    ["À propos", "/a-propos"],
  ],
  button: ["Nous contacter", "/contact"],
  footer: [
    [
      "Formations",
      [
        ["Tout le catalogue", "/formations"],
        ["Linux embarqué", "/formations?theme=linux-embarque"],
        ["Yocto et Buildroot", "/formations?theme=yocto-buildroot"],
        ["Systèmes temps réel", "/formations?theme=temps-reel"],
        ["Programmation C et C++", "/formations?theme=programmation-c"],
      ],
    ],
    [
      "Entreprises",
      [
        ["Former vos équipes", "/formation-entreprise"],
        ["Notre méthode", "/notre-methode"],
      ],
    ],
    [
      "UpWilling",
      [
        ["À propos", "/a-propos"],
        ["Actualités", "/actualites"],
        ["Nous contacter", "/contact"],
      ],
    ],
  ],
});

export const ACADEMY_ITEMS: readonly SampleItem[] = [
  ...images,
  ...trainings,
  ...sessions,
  ...articles,
  ...pages,
  navigation,
];
