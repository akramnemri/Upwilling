/**
 * Per-site kill switches (Task 3.5c): one boolean column per switch on `site_settings`. `DEFAULT true` also fills
 * the rows that already exist, so every feature stays on after the deploy. `down` drops the columns (the switches
 * are lost; every feature is on again, which is what the code does without them).
 */
import { sql, type MigrateDownArgs, type MigrateUpArgs } from "@payloadcms/db-postgres";

export async function up({ db }: MigrateUpArgs): Promise<void> {
  await db.execute(sql`
   ALTER TABLE "site_settings" ADD COLUMN "features_sign_up" boolean DEFAULT true;
  ALTER TABLE "site_settings" ADD COLUMN "features_demo_section" boolean DEFAULT true;`);
}

export async function down({ db }: MigrateDownArgs): Promise<void> {
  await db.execute(sql`
   ALTER TABLE "site_settings" DROP COLUMN "features_sign_up";
  ALTER TABLE "site_settings" DROP COLUMN "features_demo_section";`);
}
