/**
 * Rate limits (Task 3.4d): one row per limited key (an action and a visitor IP or an email address, hashed), with
 * the current fixed window's start, its hit count and when the row may be deleted. Written by hand: the table is
 * not a Payload collection (core `rate-limit` reads and writes it with SQL), so `migrate:create` cannot see it.
 * `down` drops it; nothing else depends on it.
 */
import { sql, type MigrateDownArgs, type MigrateUpArgs } from "@payloadcms/db-postgres";

export async function up({ db }: MigrateUpArgs): Promise<void> {
  await db.execute(sql`
  CREATE TABLE "rate_limits" (
  	"key" char(64) PRIMARY KEY NOT NULL,
  	"window_start" timestamp(3) with time zone NOT NULL,
  	"hits" integer NOT NULL,
  	"expires_at" timestamp(3) with time zone NOT NULL
  );
  CREATE INDEX "rate_limits_expires_at_idx" ON "rate_limits" USING btree ("expires_at");`);
}

export async function down({ db }: MigrateDownArgs): Promise<void> {
  await db.execute(sql`
  DROP TABLE "rate_limits";`);
}
