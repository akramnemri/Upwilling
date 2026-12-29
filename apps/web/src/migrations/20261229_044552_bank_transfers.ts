/**
 * Orders paid by transfer (Task 7.3, AC-08, ADR-042). The constraint of `up` and the refusal of `down` are written by hand: keep
 * them when this file is made again. Going back refuses while an order by transfer exists: it would become an order by card.
 */
import type { MigrateUpArgs, MigrateDownArgs } from "@payloadcms/db-postgres";
import { sql } from "@payloadcms/db-postgres";

export async function up({ db }: MigrateUpArgs): Promise<void> {
  await db.execute(sql`
   CREATE TYPE "public"."enum_company_orders_payment_method" AS ENUM('card', 'transfer');
  ALTER TABLE "site_settings" ADD COLUMN "features_bank_transfers" boolean DEFAULT false;
  ALTER TABLE "company_orders" ADD COLUMN "payment_method" "enum_company_orders_payment_method" DEFAULT 'card' NOT NULL;
  ALTER TABLE "company_orders" ADD COLUMN "purchase_order_number" varchar;
  ALTER TABLE "company_orders" ADD COLUMN "due_on" timestamp(3) with time zone;
  ALTER TABLE "company_orders" ADD COLUMN "held_until" timestamp(3) with time zone;
  ALTER TABLE "company_orders" ADD COLUMN "due_soon_reminder_at" timestamp(3) with time zone;
  ALTER TABLE "company_orders" ADD COLUMN "late_reminder_at" timestamp(3) with time zone;
  ALTER TABLE "company_orders" ADD COLUMN "payment_recorded_by_id" integer;
  ALTER TABLE "commerce_settings" ADD COLUMN "bank_holder" varchar;
  ALTER TABLE "commerce_settings" ADD COLUMN "iban" varchar;
  ALTER TABLE "commerce_settings" ADD COLUMN "bic" varchar;
  ALTER TABLE "company_orders" ADD CONSTRAINT "company_orders_payment_recorded_by_id_users_id_fk" FOREIGN KEY ("payment_recorded_by_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;
  CREATE INDEX "company_orders_payment_recorded_by_idx" ON "company_orders" USING btree ("payment_recorded_by_id");

  -- Written by hand. A transfer has its two days, in that order; a card has nothing of a transfer.
  ALTER TABLE "company_orders" ADD CONSTRAINT "company_orders_transfer_check" CHECK (CASE "payment_method"::text
    WHEN 'transfer' THEN "due_on" IS NOT NULL AND "held_until" IS NOT NULL AND "due_on" < "held_until"
    ELSE "due_on" IS NULL AND "held_until" IS NULL AND "purchase_order_number" IS NULL
      AND "payment_recorded_by_id" IS NULL END);`);
}

export async function down({ db }: MigrateDownArgs): Promise<void> {
  await db.execute(sql`
  DO $$ BEGIN
    IF EXISTS (SELECT 1 FROM "company_orders" WHERE "payment_method" = 'transfer') THEN
      RAISE EXCEPTION 'orders by transfer exist: going back would turn them into orders by card';
    END IF;
  END $$;
  ALTER TABLE "company_orders" DROP CONSTRAINT "company_orders_transfer_check";
  ALTER TABLE "company_orders" DROP CONSTRAINT "company_orders_payment_recorded_by_id_users_id_fk";
  
  DROP INDEX "company_orders_payment_recorded_by_idx";
  ALTER TABLE "site_settings" DROP COLUMN "features_bank_transfers";
  ALTER TABLE "company_orders" DROP COLUMN "payment_method";
  ALTER TABLE "company_orders" DROP COLUMN "purchase_order_number";
  ALTER TABLE "company_orders" DROP COLUMN "due_on";
  ALTER TABLE "company_orders" DROP COLUMN "held_until";
  ALTER TABLE "company_orders" DROP COLUMN "due_soon_reminder_at";
  ALTER TABLE "company_orders" DROP COLUMN "late_reminder_at";
  ALTER TABLE "company_orders" DROP COLUMN "payment_recorded_by_id";
  ALTER TABLE "commerce_settings" DROP COLUMN "bank_holder";
  ALTER TABLE "commerce_settings" DROP COLUMN "iban";
  ALTER TABLE "commerce_settings" DROP COLUMN "bic";
  DROP TYPE "public"."enum_company_orders_payment_method";`);
}
