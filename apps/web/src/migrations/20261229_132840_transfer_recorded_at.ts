/**
 * When a manager said that a transfer had arrived (Task 9.2, ADR-044): the analytics database counts the order in that month, so a
 * month already copied does not change. Empty for the transfers recorded before; `paid_at` is then used.
 */
import { sql, type MigrateDownArgs, type MigrateUpArgs } from "@payloadcms/db-postgres";

export async function up({ db }: MigrateUpArgs): Promise<void> {
  await db.execute(sql`
  ALTER TABLE "company_orders" ADD COLUMN "payment_recorded_at" timestamp(3) with time zone;`);
}

export async function down({ db }: MigrateDownArgs): Promise<void> {
  await db.execute(sql`
  ALTER TABLE "company_orders" DROP COLUMN "payment_recorded_at";`);
}
