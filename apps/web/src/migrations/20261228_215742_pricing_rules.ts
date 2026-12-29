/**
 * Pricing rules (Task 7.2, AC-10): promo codes, reduced rates, and the reduction kept with a company's order. The checks at the end
 * of `up` are written by hand. Orders already made have no reduction. Going back refuses while a paid order has one.
 */
import type { MigrateUpArgs, MigrateDownArgs } from "@payloadcms/db-postgres";
import { sql } from "@payloadcms/db-postgres";

export async function up({ db, payload, req }: MigrateUpArgs): Promise<void> {
  await db.execute(sql`
   CREATE TYPE "public"."enum_company_orders_reduction_kind" AS ENUM('code', 'member', 'group');
  CREATE TYPE "public"."enum_promo_codes_kind" AS ENUM('percent', 'amount');
  CREATE TYPE "public"."enum_promo_codes_startsat_tz" AS ENUM('Europe/Paris');
  CREATE TYPE "public"."enum_promo_codes_endsat_tz" AS ENUM('Europe/Paris');
  CREATE TABLE "promo_codes" (
  	"id" serial PRIMARY KEY NOT NULL,
  	"tenant_id" integer,
  	"active" boolean DEFAULT true,
  	"code" varchar NOT NULL,
  	"label" varchar NOT NULL,
  	"kind" "enum_promo_codes_kind" DEFAULT 'percent' NOT NULL,
  	"percent" numeric,
  	"amount_cents" numeric,
  	"starts_at" timestamp(3) with time zone,
  	"startsat_tz" "enum_promo_codes_startsat_tz" DEFAULT 'Europe/Paris',
  	"ends_at" timestamp(3) with time zone NOT NULL,
  	"endsat_tz" "enum_promo_codes_endsat_tz" DEFAULT 'Europe/Paris' NOT NULL,
  	"training_id" integer,
  	"max_uses" numeric NOT NULL,
  	"max_uses_per_account" numeric DEFAULT 1 NOT NULL,
  	"updated_at" timestamp(3) with time zone DEFAULT now() NOT NULL,
  	"created_at" timestamp(3) with time zone DEFAULT now() NOT NULL
  );
  
  CREATE TABLE "reduced_rates_group_rates" (
  	"_order" integer NOT NULL,
  	"_parent_id" integer NOT NULL,
  	"id" varchar PRIMARY KEY NOT NULL,
  	"min_seats" numeric NOT NULL,
  	"percent" numeric NOT NULL
  );
  
  CREATE TABLE "reduced_rates" (
  	"id" serial PRIMARY KEY NOT NULL,
  	"tenant_id" integer,
  	"member_percent" numeric,
  	"updated_at" timestamp(3) with time zone DEFAULT now() NOT NULL,
  	"created_at" timestamp(3) with time zone DEFAULT now() NOT NULL
  );
  
  ALTER TABLE "company_orders" ADD COLUMN "reduction_kind" "enum_company_orders_reduction_kind";
  ALTER TABLE "company_orders" ADD COLUMN "reduction_label" varchar;
  ALTER TABLE "company_orders" ADD COLUMN "reduction_unit_cents" numeric;
  ALTER TABLE "company_orders" ADD COLUMN "reduction_code" varchar;
  ALTER TABLE "company_orders" ADD COLUMN "promo_code_id" integer;
  ALTER TABLE "payload_locked_documents_rels" ADD COLUMN "promo_codes_id" integer;
  ALTER TABLE "payload_locked_documents_rels" ADD COLUMN "reduced_rates_id" integer;
  ALTER TABLE "promo_codes" ADD CONSTRAINT "promo_codes_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE set null ON UPDATE no action;
  ALTER TABLE "promo_codes" ADD CONSTRAINT "promo_codes_training_id_trainings_id_fk" FOREIGN KEY ("training_id") REFERENCES "public"."trainings"("id") ON DELETE set null ON UPDATE no action;
  ALTER TABLE "reduced_rates_group_rates" ADD CONSTRAINT "reduced_rates_group_rates_parent_id_fk" FOREIGN KEY ("_parent_id") REFERENCES "public"."reduced_rates"("id") ON DELETE cascade ON UPDATE no action;
  ALTER TABLE "reduced_rates" ADD CONSTRAINT "reduced_rates_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE set null ON UPDATE no action;
  CREATE INDEX "promo_codes_tenant_idx" ON "promo_codes" USING btree ("tenant_id");
  CREATE INDEX "promo_codes_training_idx" ON "promo_codes" USING btree ("training_id");
  CREATE INDEX "promo_codes_updated_at_idx" ON "promo_codes" USING btree ("updated_at");
  CREATE INDEX "promo_codes_created_at_idx" ON "promo_codes" USING btree ("created_at");
  CREATE UNIQUE INDEX "tenant_code_idx" ON "promo_codes" USING btree ("tenant_id","code");
  CREATE INDEX "reduced_rates_group_rates_order_idx" ON "reduced_rates_group_rates" USING btree ("_order");
  CREATE INDEX "reduced_rates_group_rates_parent_id_idx" ON "reduced_rates_group_rates" USING btree ("_parent_id");
  CREATE UNIQUE INDEX "reduced_rates_tenant_idx" ON "reduced_rates" USING btree ("tenant_id");
  CREATE INDEX "reduced_rates_updated_at_idx" ON "reduced_rates" USING btree ("updated_at");
  CREATE INDEX "reduced_rates_created_at_idx" ON "reduced_rates" USING btree ("created_at");
  ALTER TABLE "company_orders" ADD CONSTRAINT "company_orders_promo_code_id_promo_codes_id_fk" FOREIGN KEY ("promo_code_id") REFERENCES "public"."promo_codes"("id") ON DELETE set null ON UPDATE no action;
  ALTER TABLE "payload_locked_documents_rels" ADD CONSTRAINT "payload_locked_documents_rels_promo_codes_fk" FOREIGN KEY ("promo_codes_id") REFERENCES "public"."promo_codes"("id") ON DELETE cascade ON UPDATE no action;
  ALTER TABLE "payload_locked_documents_rels" ADD CONSTRAINT "payload_locked_documents_rels_reduced_rates_fk" FOREIGN KEY ("reduced_rates_id") REFERENCES "public"."reduced_rates"("id") ON DELETE cascade ON UPDATE no action;
  CREATE INDEX "company_orders_promo_code_idx" ON "company_orders" USING btree ("promo_code_id");
  CREATE INDEX "payload_locked_documents_rels_promo_codes_id_idx" ON "payload_locked_documents_rels" USING btree ("promo_codes_id");
  CREATE INDEX "payload_locked_documents_rels_reduced_rates_id_idx" ON "payload_locked_documents_rels" USING btree ("reduced_rates_id");

  ALTER TABLE "promo_codes" ADD CONSTRAINT "promo_codes_value_check"
    CHECK (CASE "kind" WHEN 'percent' THEN "percent" IS NOT NULL AND "percent" BETWEEN 1 AND 90
      ELSE "amount_cents" IS NOT NULL AND "amount_cents" > 0 END);
  ALTER TABLE "promo_codes" ADD CONSTRAINT "promo_codes_limits_check"
    CHECK ("max_uses" >= 1 AND "max_uses_per_account" >= 1 AND ("starts_at" IS NULL OR "starts_at" < "ends_at"));
  ALTER TABLE "reduced_rates" ADD CONSTRAINT "reduced_rates_member_check"
    CHECK ("member_percent" IS NULL OR "member_percent" BETWEEN 1 AND 90);
  ALTER TABLE "reduced_rates_group_rates" ADD CONSTRAINT "reduced_rates_group_rates_check"
    CHECK ("min_seats" >= 2 AND "percent" BETWEEN 1 AND 90);
  -- A reduction is complete or absent, and only a code has a code.
  ALTER TABLE "company_orders" ADD CONSTRAINT "company_orders_reduction_check"
    CHECK (("reduction_kind" IS NULL) = ("reduction_label" IS NULL)
      AND ("reduction_kind" IS NULL) = ("reduction_unit_cents" IS NULL)
      AND ("reduction_unit_cents" IS NULL OR "reduction_unit_cents" > 0)
      AND ("reduction_kind" IS NOT DISTINCT FROM 'code') = ("reduction_code" IS NOT NULL)
      AND ("promo_code_id" IS NULL OR "reduction_code" IS NOT NULL));`);
}

export async function down({ db, payload, req }: MigrateDownArgs): Promise<void> {
  await db.execute(sql`
   DO $$ BEGIN
    IF EXISTS (SELECT 1 FROM "company_orders" WHERE "paid_at" IS NOT NULL AND "reduction_kind" IS NOT NULL) THEN
      RAISE EXCEPTION 'paid company orders with a reduction exist: restore a backup instead of going down';
    END IF;
  END $$;
  ALTER TABLE "company_orders" DROP CONSTRAINT "company_orders_reduction_check";
  ALTER TABLE "promo_codes" DISABLE ROW LEVEL SECURITY;
  ALTER TABLE "reduced_rates_group_rates" DISABLE ROW LEVEL SECURITY;
  ALTER TABLE "reduced_rates" DISABLE ROW LEVEL SECURITY;
  DROP TABLE "promo_codes" CASCADE;
  DROP TABLE "reduced_rates_group_rates" CASCADE;
  DROP TABLE "reduced_rates" CASCADE;
  ALTER TABLE "company_orders" DROP CONSTRAINT IF EXISTS "company_orders_promo_code_id_promo_codes_id_fk";
  
  ALTER TABLE "payload_locked_documents_rels" DROP CONSTRAINT IF EXISTS "payload_locked_documents_rels_promo_codes_fk";
  
  ALTER TABLE "payload_locked_documents_rels" DROP CONSTRAINT IF EXISTS "payload_locked_documents_rels_reduced_rates_fk";
  
  DROP INDEX "company_orders_promo_code_idx";
  DROP INDEX "payload_locked_documents_rels_promo_codes_id_idx";
  DROP INDEX "payload_locked_documents_rels_reduced_rates_id_idx";
  ALTER TABLE "company_orders" DROP COLUMN "reduction_kind";
  ALTER TABLE "company_orders" DROP COLUMN "reduction_label";
  ALTER TABLE "company_orders" DROP COLUMN "reduction_unit_cents";
  ALTER TABLE "company_orders" DROP COLUMN "reduction_code";
  ALTER TABLE "company_orders" DROP COLUMN "promo_code_id";
  ALTER TABLE "payload_locked_documents_rels" DROP COLUMN "promo_codes_id";
  ALTER TABLE "payload_locked_documents_rels" DROP COLUMN "reduced_rates_id";
  DROP TYPE "public"."enum_company_orders_reduction_kind";
  DROP TYPE "public"."enum_promo_codes_kind";
  DROP TYPE "public"."enum_promo_codes_startsat_tz";
  DROP TYPE "public"."enum_promo_codes_endsat_tz";`);
}
