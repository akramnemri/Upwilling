import { DefaultTemplate } from "@payloadcms/next/templates";
import { Gutter } from "@payloadcms/ui";
import { notFound, redirect } from "next/navigation";
import type { AdminViewServerProps } from "payload";

import { currentSiteFeatures } from "../../core/server";
import { formatMonth, reportMonths, type ReportTable, SMALLEST_SHOWN } from "../report";
import { REPORT_PATH } from "../report-path";
import { findAudienceReport, findReportSites } from "../services/audience-report";
import { OTHER_REFERRERS } from "../services/page-counters";

const pageName = (path: string): string =>
  path === "/"
    ? "/ (accueil)"
    : path === "/formateurs/[slug]"
      ? "Toutes les fiches formateurs"
      : path;
const referrerName = (domain: string): string =>
  domain === OTHER_REFERRERS ? "Autres sites" : domain;

/**
 * The audience report in the admin (Task 5.8b): one site and one month at a time, rounded. Payload lets anyone open a
 * custom page, so this one checks its reader itself.
 */
export async function AudienceReport({
  initPageResult,
  params,
  searchParams,
}: AdminViewServerProps) {
  const { req, permissions, visibleEntities, locale } = initPageResult;
  const { payload, user, i18n } = req;
  if (!user) {
    redirect(`/admin/login?redirect=${encodeURIComponent(REPORT_PATH)}`);
  }
  const sites = await findReportSites(payload, user);
  const [firstSite] = sites;
  if (firstSite === undefined) {
    notFound();
  }
  // Anything but a site and a month from the lists shows the first of each.
  const site = sites.find(({ slug }) => slug === searchParams?.site) ?? firstSite;
  const months = reportMonths(new Date());
  const month = months.find((value) => value === searchParams?.mois) ?? months[0] ?? "";
  const [{ pages, referrers }, features] = await Promise.all([
    findAudienceReport(payload, site, month),
    currentSiteFeatures(site.slug),
  ]);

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
        <h1>Mesure d’audience</h1>
        <p>
          Chiffres indicatifs, arrondis à la dizaine. Ils comptent des pages vues, pas des
          personnes. Certains robots sont comptés, et les visiteurs qui ont refusé la mesure ne le
          sont pas.
        </p>
        {!features.audienceMeasurement && (
          <p>
            <strong>La mesure est désactivée sur ce site : rien n’est compté en ce moment.</strong>
          </p>
        )}
        <form method="get" action={REPORT_PATH}>
          <p>
            <label htmlFor="site">Site</label>{" "}
            <select id="site" name="site" defaultValue={site.slug} key={site.slug}>
              {sites.map(({ slug, name }) => (
                <option key={slug} value={slug}>
                  {name}
                </option>
              ))}
            </select>{" "}
            <label htmlFor="mois">Mois</label>{" "}
            <select id="mois" name="mois" defaultValue={month} key={month}>
              {months.map((value) => (
                <option key={value} value={value}>
                  {formatMonth(value)}
                </option>
              ))}
            </select>{" "}
            <button type="submit">Afficher</button>
          </p>
        </form>
        <h2>
          {site.name}, {formatMonth(month)}
        </h2>
        <Figures title="Pages vues" heading="Page" table={pages} nameOf={pageName} />
        <Figures
          title="Sites d’où viennent les visiteurs"
          heading="Site"
          table={referrers}
          nameOf={referrerName}
        />
      </Gutter>
    </DefaultTemplate>
  );
}

function Figures({
  title,
  heading,
  table: { lines, total, hidden },
  nameOf,
}: Readonly<{
  title: string;
  heading: string;
  table: ReportTable;
  nameOf: (name: string) => string;
}>) {
  if (lines.length === 0) {
    return (
      <>
        <h3>{title}</h3>
        <p>Rien n’a été compté ce mois-ci.</p>
      </>
    );
  }
  return (
    <div className="table">
      <table>
        <caption style={{ textAlign: "start" }}>
          <h3>{title}</h3>
        </caption>
        <thead>
          <tr>
            <th scope="col">{heading}</th>
            <th scope="col">Vues</th>
          </tr>
        </thead>
        <tbody>
          {lines.map(({ name, views }) => (
            <tr key={name}>
              <td>{nameOf(name)}</td>
              <td>
                {views === null ? `moins de ${SMALLEST_SHOWN}` : views.toLocaleString("fr-FR")}
              </td>
            </tr>
          ))}
        </tbody>
        <tfoot>
          <tr>
            <th scope="row" style={{ textAlign: "start" }}>
              Somme des chiffres arrondis, sans les lignes « moins de 10 »
            </th>
            <td>{total.toLocaleString("fr-FR")}</td>
          </tr>
        </tfoot>
      </table>
      {hidden > 0 && <p>{hidden.toLocaleString("fr-FR")} autres lignes ne sont pas affichées.</p>}
    </div>
  );
}
