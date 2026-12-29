import {
  Alert,
  ButtonLink,
  Card,
  CardBody,
  EmptyState,
  Heading,
  Link,
  Stack,
  Text,
} from "@upwilling/design-system/react";
import type { Metadata } from "next";
import { redirect } from "next/navigation";

import { getPayloadClient } from "../../../../lib/payload-client";
import { CATALOG_PATH, COMPANY_ORDERS_PATH, formatMoment } from "../../../../modules/catalog";
import { FEATURE_COPY } from "../../../../modules/core";
import { ACCOUNT_PATHS, currentUser } from "../../../../modules/core/server";
import { type AccessState, courseHref, OPENED_PARAM } from "../../../../modules/lms";
import {
  CourseProgress,
  findMyCourses,
  type MyCourse,
  requireLmsSite,
} from "../../../../modules/lms/server";
import { ACCOUNT_ROBOTS, AccountShell } from "../account-shell";

// Personal: rendered per request, for the logged-in account only.
export const dynamic = "force-dynamic";

export const metadata: Metadata = { title: "Mes formations", robots: ACCOUNT_ROBOTS };

const isIn =
  (...states: AccessState[]) =>
  ({ state }: MyCourse) =>
    states.includes(state);

/** In this order; an empty group is not shown. */
const GROUPS: readonly { title: string; has: (course: MyCourse) => boolean }[] = [
  { title: "En cours", has: (course) => isIn("open")(course) && !course.progress?.finished },
  { title: "À venir", has: isIn("upcoming") },
  { title: "Terminées", has: (course) => course.progress?.finished === true },
  { title: "Indisponibles pour le moment", has: isIn("unavailable") },
  { title: "Accès terminés", has: isIn("over", "withdrawn") },
];

function accessSentence({ state, startsAt, endsAt }: MyCourse): string {
  switch (state) {
    case "open":
      return endsAt === null
        ? "Accès sans date de fin."
        : `Accès ouvert jusqu’au ${formatMoment(endsAt)} (heure de Paris).`;
    case "upcoming": {
      const end = endsAt === null ? "" : `, jusqu’au ${formatMoment(endsAt)}`;
      return startsAt === null
        ? "Accès à venir."
        : `Accès à partir du ${formatMoment(startsAt)}${end} (heure de Paris).`;
    }
    case "unavailable":
      return "L’académie a retiré ce cours du site pour le moment. Votre accès et votre progression sont gardés.";
    case "over":
      return endsAt === null
        ? "Votre accès est terminé."
        : `Votre accès s’est terminé le ${formatMoment(endsAt)}. Pour le prolonger, contactez l’académie.`;
    case "withdrawn":
      return "L’académie a mis fin à cet accès. Si c’est une erreur, contactez-la.";
  }
}

type Props = Readonly<{ searchParams: Promise<Record<string, string | string[] | undefined>> }>;

/** « Mes formations » (Task 8.3, AC-04): the online courses of the logged-in account, and what they can do with each. */
export default async function MyCoursesPage({ searchParams }: Props) {
  const tenant = await requireLmsSite();
  const payload = await getPayloadClient();
  const user = await currentUser(payload);
  if (user === null) {
    redirect(ACCOUNT_PATHS.login);
  }
  const courses = await findMyCourses(payload, user);
  const justOpened = (await searchParams)[OPENED_PARAM] !== undefined;
  return (
    <AccountShell tenant={tenant} title="Mes formations">
      {courses === null ? (
        <Alert tone="info">{FEATURE_COPY.onlineCourses.offMessage}</Alert>
      ) : courses.length === 0 ? (
        <EmptyState
          title="Aucun cours en ligne sur ce compte"
          titleLevel={2}
          description="Vous avez reçu une invitation par e-mail ? Ouvrez le lien qu’elle contient : le cours apparaîtra ici. Pensez à regarder dans les indésirables. Si votre entreprise vous a inscrit et que vous n’avez rien reçu, contactez l’académie."
          action={<ButtonLink href={CATALOG_PATH}>Voir les formations</ButtonLink>}
        />
      ) : (
        <>
          {justOpened && courses.some(isIn("upcoming")) && (
            <Alert tone="success" title="Votre accès est enregistré">
              Le cours s’ouvrira à la date indiquée ci-dessous.
            </Alert>
          )}
          {GROUPS.map(({ title, has }) => {
            const group = courses.filter(has);
            return group.length === 0 ? null : (
              <Stack key={title} as="section" gap="4">
                <Heading level={2}>{title}</Heading>
                <ul className="flex flex-col gap-4">
                  {group.map((course) => (
                    <li key={course.id}>
                      <Card as="div">
                        <CardBody>
                          <Stack gap="3">
                            <Heading level={3} size="xl">
                              {course.state === "open" ? (
                                <Link href={courseHref(course.id)}>{course.title}</Link>
                              ) : (
                                course.title
                              )}
                            </Heading>
                            {course.progress !== null && (
                              <CourseProgress progress={course.progress} />
                            )}
                            <Text>{accessSentence(course)}</Text>
                          </Stack>
                        </CardBody>
                      </Card>
                    </li>
                  ))}
                </ul>
              </Stack>
            );
          })}
        </>
      )}
      <Text>
        Vous avez commandé pour votre entreprise ?{" "}
        <Link href={COMPANY_ORDERS_PATH}>Voir mes commandes</Link>
      </Text>
    </AccountShell>
  );
}
