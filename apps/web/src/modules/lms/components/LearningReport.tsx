import { DefaultTemplate } from "@payloadcms/next/templates";
import { Gutter } from "@payloadcms/ui";
import { notFound, redirect } from "next/navigation";
import type { AdminViewServerProps } from "payload";

import { formatMonth, reportMonths } from "../../analytics/server";
import { currentSiteFeatures } from "../../core/server";
import { LMS_SITE } from "../definitions";
import { LEARNING_REPORT_PATH } from "../learning/admin";
import { REPORT_STEPS, type ReportStep, type Share, SMALLEST_GROUP } from "../learning/report";
import {
  canReadLearningReport,
  findLearningReport,
  type LearningFigures,
} from "../services/learning-report";

const STEP_LABELS: Readonly<Record<ReportStep, string>> = {
  started: "Ont ouvert une leçon",
  quarter: "Un quart du cours",
  half: "La moitié",
  threeQuarters: "Trois quarts",
  completed: "Cours terminé",
};
const STOP_LABELS: Readonly<Record<ReportStep, string>> = {
  started: "Avant la première leçon",
  quarter: "Avant le premier quart",
  half: "Entre un quart et la moitié",
  threeQuarters: "Entre la moitié et les trois quarts",
  completed: "Dans le dernier quart",
};

/** The two ends say « or less », « or more »: never « nobody » or « everybody » (learning/report.ts). */
function shareText(share: Share): string {
  if (share <= 10) {
    return "10 % ou moins";
  }
  return share >= 90 ? "90 % ou plus" : `environ ${String(share)} %`;
}

/**
 * How the online courses are followed (Task 9.1; DA-03): how far people go, and where they stop. Read-only. Payload lets anyone
 * open a custom page, so this one checks its reader itself.
 */
export async function LearningReport({
  initPageResult,
  params,
  searchParams,
}: AdminViewServerProps) {
  const { req, permissions, visibleEntities, locale } = initPageResult;
  const { payload, user, i18n } = req;
  if (!user) {
    redirect(`/admin/login?redirect=${encodeURIComponent(LEARNING_REPORT_PATH)}`);
  }
  if (!(await canReadLearningReport(user))) {
    notFound();
  }
  const [figures, features] = await Promise.all([
    findLearningReport(payload),
    currentSiteFeatures(LMS_SITE),
  ]);
  const since = reportMonths(new Date()).at(-1) ?? "";

  return (
    <DefaultTemplate
      i18n={i18n}
      {...(locale === undefined ? {} : { locale })}
      {...(params === undefined ? {} : { params })}
      payload={payload}
      permissions={permissions}
      req={req}
      {...(searchParams === undefined ? {} : { searchParams })}
      user={user}
      visibleEntities={visibleEntities}
    >
      <Gutter>
        <h1>Suivi des cours</h1>
        <p>
          Jusqu’où vont les personnes qui suivent un cours en ligne, et où elles s’arrêtent. Les
          chiffres portent sur les accès ouverts depuis {formatMonth(since)}.
        </p>
        {!features.audienceMeasurement && (
          <p>
            <strong>
              La mesure est désactivée sur ce site : rien n’est compté en ce moment. Elle s’active
              dans « Réglages du site », « Interrupteurs », « Mesure d’audience ».
            </strong>
          </p>
        )}
        <CourseTables figures={figures} />
        <h2>Lire ces chiffres</h2>
        <ul>
          <li>Une personne encore en cours de route compte comme les autres, là où elle en est.</li>
          <li>
            Une leçon est terminée quand la personne le dit : ce n’est pas une preuve de présence.
          </li>
          <li>
            Les pourcentages sont arrondis, et rien n’est affiché en dessous de {SMALLEST_GROUP}{" "}
            personnes : ces chiffres servent à améliorer un cours, pas à suivre quelqu’un.
          </li>
          <li>
            Un accès ouvert pendant que la mesure était désactivée n’est pas compté, même plus tard.
          </li>
        </ul>
      </Gutter>
    </DefaultTemplate>
  );
}

function CourseTables({ figures: { courses, tooSmall } }: Readonly<{ figures: LearningFigures }>) {
  if (courses.length === 0 && tooSmall.length === 0) {
    return <p>Aucun accès à un cours n’a été compté.</p>;
  }
  const headings = [
    "Cours",
    "Accès ouverts",
    ...REPORT_STEPS.map((step) => STEP_LABELS[step]),
    "Où l’on s’arrête le plus",
    "Accès fini sans terminer le cours",
    "Accès retiré avant la fin du cours",
  ];
  return (
    <>
      {courses.length > 0 && (
        <div className="table">
          <table>
            <caption style={{ textAlign: "start" }}>
              <h2>Par cours</h2>
            </caption>
            <thead>
              <tr>
                {headings.map((heading) => (
                  <th key={heading} scope="col">
                    {heading}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {courses.map((line) => (
                <tr key={line.courseId}>
                  <th scope="row" style={{ textAlign: "start", fontWeight: "normal" }}>
                    {line.title}
                  </th>
                  <td>{line.people.toLocaleString("fr-FR")}</td>
                  {REPORT_STEPS.map((step) => (
                    <td key={step}>{shareText(line.steps[step])}</td>
                  ))}
                  <td>
                    {line.stopsBefore === null
                      ? "Pas d’arrêt marqué"
                      : STOP_LABELS[line.stopsBefore]}
                  </td>
                  <td>{shareText(line.endedUnfinished)}</td>
                  <td>{shareText(line.withdrawn)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {tooSmall.length > 0 && (
        <>
          <h2>Moins de {SMALLEST_GROUP} personnes</h2>
          <p>Trop peu de personnes pour afficher des chiffres :</p>
          <ul>
            {tooSmall.map((title, index) => (
              <li key={`${title}-${String(index)}`}>{title}</li>
            ))}
          </ul>
        </>
      )}
    </>
  );
}
