import { sampleArticle, sampleImage, sampleNavigation, samplePage, samplePlan } from "./build";
import type { SampleItem } from "./loader";
import { h2, ol, p, richText, ul } from "./text";

/**
 * Sample content of the association. Its actions are examples and say so; no figure, partner, testimonial or person is
 * invented, and nothing is said about taxes or receipts.
 */
const SITE = "careerboost";

const images: SampleItem[] = [
  sampleImage(
    SITE,
    "association-accueil",
    "Illustration : un chemin monte vers un drapeau, devant un soleil levant",
  ),
  sampleImage(SITE, "association-echange", "Illustration : deux bulles de conversation"),
  sampleImage(SITE, "association-agenda", "Illustration : un calendrier avec un jour coché"),
  sampleImage(
    SITE,
    "association-candidature",
    "Illustration : un CV et une liste de points vérifiés",
  ),
  sampleImage(
    SITE,
    "association-entraide",
    "Illustration : un réseau de points reliés autour d’un cœur",
  ),
];

const plans: SampleItem[] = [
  samplePlan({
    name: "Étudiant ou en recherche d’emploi (exemple)",
    description: "Montant d’exemple, à fixer par l’association.",
    amountCents: 1_000,
    position: 1,
  }),
  samplePlan({
    name: "Membre (exemple)",
    description: "Montant d’exemple, à fixer par l’association.",
    amountCents: 2_500,
    position: 2,
  }),
  samplePlan({
    name: "Membre de soutien (exemple)",
    description: "Montant d’exemple, à fixer par l’association.",
    amountCents: 6_000,
    position: 3,
  }),
];

const articles: SampleItem[] = [
  sampleArticle(SITE, {
    slug: "bienvenue-sur-notre-site",
    title: "Bienvenue sur notre site",
    summary:
      "Actualités, documents, adhésion, bénévolat : tout ce qui fait vivre l’association se trouve désormais au même endroit.",
    image: "association-entraide",
    age: 3,
    featured: true,
    text: [
      p(
        "Ce site est le point de rendez-vous de l’association. Vous y trouverez nos actualités, nos documents et les différentes façons de participer.",
      ),
      h2("Ce que vous pouvez y faire"),
      ul(
        "suivre nos actualités et nos prochains rendez-vous ;",
        "nous écrire depuis la page de contact ;",
        "proposer un peu de votre temps comme bénévole.",
      ),
      p("Une question, une idée ? Écrivez-nous : chaque message est lu."),
    ],
  }),
  sampleArticle(SITE, {
    slug: "cinq-conseils-pour-votre-cv",
    title: "Cinq conseils simples pour un CV qui se lit bien",
    summary:
      "Un recruteur parcourt un CV avant de le lire. Voici comment l’aider à trouver l’essentiel du premier coup d’œil.",
    image: "association-candidature",
    age: 15,
    text: [
      p(
        "Un bon CV ne raconte pas toute une vie : il donne envie de vous rencontrer. Ces cinq conseils demandent une heure et changent beaucoup de choses.",
      ),
      ol(
        "**Un titre clair.** Écrivez le poste que vous cherchez, pas « Curriculum vitæ ».",
        "**L’essentiel en haut.** Votre expérience la plus utile pour ce poste vient en premier.",
        "**Des résultats.** « J’ai réorganisé le stock » en dit plus que « gestion du stock ».",
        "**De l’air.** Une page, des marges, et une police facile à lire.",
        "**Un second regard.** Faites-le relire à voix haute par quelqu’un d’autre.",
      ),
      h2("Et les périodes sans emploi ?"),
      p(
        "Inutile de les cacher. Une formation, un engagement associatif ou un projet personnel y ont toute leur place.",
      ),
    ],
  }),
  sampleArticle(SITE, {
    slug: "preparer-un-entretien",
    title: "Préparer un entretien en une soirée",
    summary:
      "Le trac vient souvent de l’inconnu. Une préparation simple, en trois temps, suffit pour arriver plus serein.",
    image: "association-echange",
    age: 29,
    highlightOnOtherSite: true,
    text: [
      p("Vous avez un entretien demain ? Une soirée calme suffit pour l’essentiel."),
      h2("1. Comprendre le poste"),
      p(
        "Relisez l’annonce et soulignez les trois compétences qui reviennent le plus. Ce sont elles qui guideront la conversation.",
      ),
      h2("2. Préparer trois histoires"),
      p(
        "Pour chaque compétence, choisissez un moment vécu : la situation, ce que vous avez fait, le résultat. Deux minutes par histoire, pas plus.",
      ),
      h2("3. Écrire vos questions"),
      p(
        "« À quoi ressemble une première semaine ? » « Comment l’équipe travaille-t-elle ? » Poser des questions montre que vous vous projetez déjà.",
      ),
      p(
        "Enfin, préparez vos affaires et votre trajet la veille : c’est du calme gagné pour le matin.",
      ),
    ],
  }),
  sampleArticle(SITE, {
    slug: "a-quoi-ressemble-le-benevolat",
    title: "Donner deux heures : à quoi ressemble le bénévolat ?",
    summary:
      "Relire un CV, accueillir un groupe, partager son métier : toutes les aides comptent, même les plus courtes.",
    image: "association-agenda",
    age: 44,
    text: [
      p(
        "On imagine souvent que le bénévolat demande beaucoup de temps. Bien des missions tiennent pourtant en deux heures.",
      ),
      h2("Quelques exemples de missions"),
      ul(
        "relire un CV et en discuter ;",
        "jouer le rôle du recruteur pendant un entretien d’entraînement ;",
        "raconter son métier à un petit groupe ;",
        "aider à préparer une salle ou à accueillir les participants.",
      ),
      h2("Comment commencer ?"),
      p(
        "Présentez-vous en quelques lignes depuis la page « Devenir bénévole ». Dites simplement ce que vous aimez faire et quand vous êtes disponible.",
      ),
    ],
  }),
];

const pages: SampleItem[] = [
  samplePage(SITE, {
    slug: "accueil",
    title: "Accueil",
    seo: {
      title: "UpWilling Career Boost | L’association",
      description:
        "Une association pour avancer dans sa vie professionnelle : conseils, ateliers et entraide. Découvrez nos actions et rejoignez-nous.",
    },
    hero: {
      title: "Investir en vous aujourd’hui, construire la vie que vous voulez demain",
      lead: "Career Boost réunit des personnes qui avancent dans leur vie professionnelle et d’autres qui les y aident.",
      highlights: ["Ouvert à tous les parcours", "De l’entraide concrète", "Une équipe bénévole"],
      actions: [
        ["Découvrir nos actions", "/nos-actions"],
        ["Nous soutenir", "/nous-soutenir"],
      ],
    },
    image: "association-accueil",
    blocks: [
      {
        blockType: "painPoints",
        background: "surface",
        eyebrow: "Vous vous reconnaissez ?",
        title: "On avance mieux à plusieurs",
        items: [
          {
            icon: "compass",
            title: "Changer de voie",
            text: "L’envie est là, mais le premier pas reste flou.",
          },
          {
            icon: "message",
            title: "Se présenter",
            text: "Parler de soi en entretien n’a rien de naturel.",
          },
          {
            icon: "clock",
            title: "Reprendre confiance",
            text: "Après une pause, on oublie vite ce que l’on sait faire.",
          },
          {
            icon: "users",
            title: "Trouver un réseau",
            text: "Tout le monde n’a pas quelqu’un à appeler dans le métier visé.",
          },
        ],
      },
      {
        blockType: "features",
        background: "muted",
        eyebrow: "Nos actions",
        title: "Des coups de pouce concrets",
        lead: "Exemples d’actions, à remplacer par celles de l’association.",
        items: [
          {
            icon: "puzzle",
            title: "Ateliers CV et lettre",
            text: "En petit groupe, on repart avec un CV clair et relu.",
            wide: true,
          },
          {
            icon: "message",
            title: "Entretiens d’entraînement",
            text: "Une conversation bienveillante, puis un retour utile.",
          },
          {
            icon: "handshake",
            title: "Rencontres métiers",
            text: "Quelqu’un raconte son quotidien, vous posez vos questions.",
          },
          {
            icon: "graduation",
            title: "Orientation et formation",
            text: "Faire le point sur ses envies, puis trouver une formation qui y mène.",
            wide: true,
          },
        ],
      },
      {
        blockType: "audienceTracks",
        eyebrow: "Participer",
        title: "Trois façons d’agir avec nous",
        tracks: [
          {
            title: "Devenir membre",
            text: "Participez à la vie de l’association et à ses décisions.",
            button: { label: "Adhérer", href: "/adhesion" },
          },
          {
            title: "Faire un don",
            text: "Aidez-nous à organiser les prochains rendez-vous.",
            button: { label: "Donner", href: "/don" },
          },
          {
            title: "Devenir bénévole",
            text: "Partagez votre expérience, même deux heures de temps en temps.",
            button: { label: "Proposer mon aide", href: "/benevolat" },
          },
        ],
      },
      {
        blockType: "faq",
        background: "muted",
        eyebrow: "Questions fréquentes",
        title: "Bon à savoir",
        items: [
          {
            question: "À qui s’adresse l’association ?",
            answer:
              "À toute personne qui veut avancer dans sa vie professionnelle : première expérience, reconversion ou reprise. Réponse d’exemple, à valider.",
          },
          {
            question: "Faut-il être membre pour participer ?",
            answer: "Réponse d’exemple, à compléter selon les règles de l’association.",
          },
          {
            question: "Je n’ai jamais été bénévole : est-ce possible ?",
            answer:
              "Oui. Dites-nous ce que vous aimez faire : nous chercherons ensemble une mission qui vous convient.",
          },
          {
            question: "Où trouver les documents de l’association ?",
            answer: "Les documents publiés sont sur la page « Documents ».",
          },
        ],
      },
    ],
  }),
  samplePage(SITE, {
    slug: "a-propos",
    title: "À propos",
    seo: {
      title: "À propos | UpWilling Career Boost",
      description: "La mission de l’association, ses valeurs et la façon dont elle fonctionne.",
    },
    hero: {
      title: "Apprendre. Évoluer. Réussir.",
      lead: "Career Boost est une association. Sa mission : aider chacun à construire la vie professionnelle qu’il souhaite.",
      actions: [["Voir nos actions", "/nos-actions"]],
    },
    image: "association-entraide",
    blocks: [
      {
        blockType: "richText",
        eyebrow: "Notre mission",
        title: "Donner à chacun les moyens d’avancer",
        text: richText(
          p(
            "Un parcours professionnel n’est presque jamais une ligne droite. Il y a des départs, des pauses, des virages. À chacun de ces moments, une conversation au bon moment peut tout changer.",
          ),
          p("C’est ce que nous voulons rendre possible, simplement :"),
          ul(
            "en partageant des conseils clairs et gratuits ;",
            "en organisant des rencontres à taille humaine ;",
            "en reliant ceux qui cherchent et ceux qui peuvent aider.",
          ),
        ),
      },
      {
        blockType: "features",
        background: "muted",
        title: "Nos valeurs",
        lead: "Exemples, à valider par l’association.",
        items: [
          {
            icon: "heart",
            title: "Le respect",
            text: "Chaque parcours a sa valeur, et personne n’est jugé.",
          },
          {
            icon: "handshake",
            title: "L’entraide",
            text: "Celui qui reçoit aujourd’hui donnera peut-être demain.",
          },
          {
            icon: "target",
            title: "Le concret",
            text: "On repart toujours avec une prochaine étape.",
          },
        ],
      },
      {
        blockType: "richText",
        title: "Le bureau et les documents",
        text: richText(
          p(
            "Emplacement d’exemple : la composition du bureau, avec l’accord des personnes citées.",
          ),
          p("Les documents publiés par l’association sont réunis sur la page « Documents »."),
        ),
      },
    ],
  }),
  samplePage(SITE, {
    slug: "nos-actions",
    title: "Nos actions",
    seo: {
      title: "Nos actions | UpWilling Career Boost",
      description:
        "Ateliers, entretiens d’entraînement, rencontres métiers : les actions de l’association, étape par étape.",
    },
    hero: {
      title: "Des rendez-vous simples, utiles tout de suite",
      lead: "Ateliers, entretiens d’entraînement, rencontres : des exemples d’actions, à remplacer par celles de l’association.",
      actions: [
        ["Nous contacter", "/contact"],
        ["Lire nos conseils", "/actualites"],
      ],
    },
    image: "association-agenda",
    blocks: [
      {
        blockType: "audienceTracks",
        title: "Selon votre besoin",
        tracks: [
          {
            label: "Se préparer",
            title: "Ateliers",
            text: "On travaille en petit groupe sur un sujet précis.",
            points: [
              { text: "CV et lettre" },
              { text: "Profil en ligne" },
              { text: "Recherche d’offres" },
            ],
          },
          {
            label: "S’entraîner",
            title: "Entretiens blancs",
            text: "Un entretien comme en vrai, sans enjeu.",
            points: [{ text: "Une mise en situation" }, { text: "Un retour écrit" }],
          },
          {
            label: "S’inspirer",
            title: "Rencontres métiers",
            text: "Quelqu’un raconte son métier, sans discours tout fait.",
            points: [{ text: "Un petit groupe" }, { text: "Toutes vos questions" }],
          },
        ],
      },
      {
        blockType: "steps",
        background: "muted",
        title: "Comment ça se passe ?",
        lead: "Un déroulement d’exemple.",
        steps: [
          { title: "Vous nous écrivez", text: "Quelques lignes sur votre situation suffisent." },
          { title: "On fait le point", text: "Un échange pour choisir l’action la plus utile." },
          {
            title: "Vous participez",
            text: "Un atelier, un entretien ou une rencontre.",
            deliverable: "une prochaine étape claire",
          },
        ],
      },
    ],
  }),
  samplePage(SITE, {
    slug: "nous-soutenir",
    title: "Nous soutenir",
    seo: {
      title: "Nous soutenir | UpWilling Career Boost",
      description:
        "Adhérer, donner ou offrir un peu de son temps : trois façons de soutenir l’association.",
    },
    hero: {
      title: "Votre soutien ouvre des portes",
      lead: "Adhérer, donner ou offrir un peu de son temps : choisissez ce qui vous ressemble.",
      actions: [
        ["Adhérer", "/adhesion"],
        ["Faire un don", "/don"],
      ],
    },
    image: "association-echange",
    blocks: [
      {
        blockType: "audienceTracks",
        title: "Trois façons de participer",
        tracks: [
          {
            label: "Adhésion",
            title: "Devenir membre",
            text: "Une cotisation pour une année, à partir du jour du paiement.",
            points: [
              { text: "Inscription en ligne" },
              { text: "Votre adhésion dans votre espace personnel" },
            ],
            button: { label: "Voir les formules", href: "/adhesion" },
          },
          {
            label: "Don",
            title: "Faire un don",
            text: "Un don ponctuel, du montant de votre choix.",
            points: [{ text: "Sans créer de compte" }, { text: "Paiement par carte" }],
            button: { label: "Faire un don", href: "/don" },
          },
          {
            label: "Temps",
            title: "Devenir bénévole",
            text: "Votre expérience peut aider quelqu’un, même en deux heures.",
            points: [{ text: "Des missions courtes" }, { text: "À votre rythme" }],
            button: { label: "Proposer mon aide", href: "/benevolat" },
          },
        ],
      },
      {
        blockType: "features",
        background: "muted",
        title: "À quoi sert votre soutien ?",
        lead: "Exemples d’utilisation, à confirmer par l’association.",
        items: [
          { icon: "mapPin", title: "Des lieux", text: "Une salle pour se retrouver." },
          { icon: "book", title: "Des supports", text: "Des guides à emporter chez soi." },
          { icon: "users", title: "Des rencontres", text: "Davantage de rendez-vous ouverts." },
        ],
      },
    ],
  }),
];

const navigation = sampleNavigation(SITE, {
  items: [
    ["Accueil", "/"],
    ["À propos", "/a-propos"],
    ["Nos actions", "/nos-actions"],
    ["Actualités", "/actualites"],
    ["Nous soutenir", "/nous-soutenir"],
  ],
  button: ["Nous contacter", "/contact"],
  footer: [
    [
      "L’association",
      [
        ["À propos", "/a-propos"],
        ["Nos actions", "/nos-actions"],
        ["Actualités", "/actualites"],
        ["Documents", "/documents"],
      ],
    ],
    [
      "Participer",
      [
        ["Adhérer", "/adhesion"],
        ["Faire un don", "/don"],
        ["Devenir bénévole", "/benevolat"],
        ["Nous contacter", "/contact"],
      ],
    ],
  ],
});

export const CAREER_BOOST_ITEMS: readonly SampleItem[] = [
  ...images,
  ...plans,
  ...articles,
  ...pages,
  navigation,
];
