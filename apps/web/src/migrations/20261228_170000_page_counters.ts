/**
 * Page counters (Task 5.8b, ADR-028): one number per site, day (Europe/Paris) and page, and apart from it one per site,
 * day and referrer domain. No row per visit, no time, no visitor. Written by hand, without a schema snapshot: these are
 * not Payload collections (analytics `page-counters` reads and writes them with SQL), so `migrate:create` cannot see
 * them. The primary keys start with the site and the day, which the report reads by; the daily deletion looks for the
 * day alone, in tables that stay small. `down` loses the numbers; nothing else depends on them.
 */
import { sql, type MigrateDownArgs, type MigrateUpArgs } from "@payloadcms/db-postgres";

export async function up({ db }: MigrateUpArgs): Promise<void> {
  await db.execute(sql`
  CREATE TABLE "analytics_page_views" (
  	"tenant_id" integer NOT NULL,
  	"day" date NOT NULL,
  	"path" text NOT NULL,
  	"views" integer NOT NULL,
  	CONSTRAINT "analytics_page_views_pk" PRIMARY KEY ("tenant_id", "day", "path"),
  	CONSTRAINT "analytics_page_views_tenant_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id")
  );
  CREATE TABLE "analytics_referrers" (
  	"tenant_id" integer NOT NULL,
  	"day" date NOT NULL,
  	"domain" text NOT NULL,
  	"views" integer NOT NULL,
  	CONSTRAINT "analytics_referrers_pk" PRIMARY KEY ("tenant_id", "day", "domain"),
  	CONSTRAINT "analytics_referrers_tenant_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id")
  );`);
}

export async function down({ db }: MigrateDownArgs): Promise<void> {
  await db.execute(sql`
  DROP TABLE "analytics_referrers";
  DROP TABLE "analytics_page_views";`);
}
