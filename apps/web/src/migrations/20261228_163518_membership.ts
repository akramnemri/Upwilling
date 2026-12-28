/**
 * Membership plans and memberships of the association (Task 5.5; CB-02, CB-03), and the « Adhésions ouvertes » switch.
 * New, empty tables: no plan is created here, so nothing is on sale until the association enters its own. The switch
 * is off on every existing settings document.
 */
import type { MigrateUpArgs, MigrateDownArgs } from "@payloadcms/db-postgres";
import { sql } from "@payloadcms/db-postgres";

export async function up({ db, payload, req }: MigrateUpArgs): Promise<void> {
  await db.execute(sql`
   CREATE TYPE "public"."enum_memberships_status" AS ENUM('pending_payment', 'active', 'expired', 'cancelled');
  CREATE TABLE "membership_plans" (
  	"id" serial PRIMARY KEY NOT NULL,
  	"tenant_id" integer,
  	"name" varchar NOT NULL,
  	"description" varchar,
  	"amount_cents" numeric NOT NULL,
  	"duration_months" numeric DEFAULT 12 NOT NULL,
  	"active" boolean DEFAULT false,
  	"position" numeric DEFAULT 0 NOT NULL,
  	"updated_at" timestamp(3) with time zone DEFAULT now() NOT NULL,
  	"created_at" timestamp(3) with time zone DEFAULT now() NOT NULL
  );
  
  CREATE TABLE "memberships" (
  	"id" serial PRIMARY KEY NOT NULL,
  	"tenant_id" integer,
  	"status" "enum_memberships_status" NOT NULL,
  	"to_refund" boolean DEFAULT false,
  	"member_id" integer,
  	"plan_name" varchar NOT NULL,
  	"amount_cents" numeric NOT NULL,
  	"duration_months" numeric NOT NULL,
  	"starts_at" timestamp(3) with time zone,
  	"ends_at" timestamp(3) with time zone,
  	"paid_at" timestamp(3) with time zone,
  	"plan_id" integer,
  	"renewal_of_id" integer,
  	"order_reference" varchar NOT NULL,
  	"updated_at" timestamp(3) with time zone DEFAULT now() NOT NULL,
  	"created_at" timestamp(3) with time zone DEFAULT now() NOT NULL
  );
  
  ALTER TABLE "site_settings" ADD COLUMN "features_membership" boolean DEFAULT false;
  ALTER TABLE "payload_locked_documents_rels" ADD COLUMN "membership_plans_id" integer;
  ALTER TABLE "payload_locked_documents_rels" ADD COLUMN "memberships_id" integer;
  ALTER TABLE "membership_plans" ADD CONSTRAINT "membership_plans_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE set null ON UPDATE no action;
  ALTER TABLE "memberships" ADD CONSTRAINT "memberships_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE set null ON UPDATE no action;
  ALTER TABLE "memberships" ADD CONSTRAINT "memberships_member_id_users_id_fk" FOREIGN KEY ("member_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;
  ALTER TABLE "memberships" ADD CONSTRAINT "memberships_plan_id_membership_plans_id_fk" FOREIGN KEY ("plan_id") REFERENCES "public"."membership_plans"("id") ON DELETE set null ON UPDATE no action;
  ALTER TABLE "memberships" ADD CONSTRAINT "memberships_renewal_of_id_memberships_id_fk" FOREIGN KEY ("renewal_of_id") REFERENCES "public"."memberships"("id") ON DELETE set null ON UPDATE no action;
  CREATE INDEX "membership_plans_tenant_idx" ON "membership_plans" USING btree ("tenant_id");
  CREATE INDEX "membership_plans_active_idx" ON "membership_plans" USING btree ("active");
  CREATE INDEX "membership_plans_updated_at_idx" ON "membership_plans" USING btree ("updated_at");
  CREATE INDEX "membership_plans_created_at_idx" ON "membership_plans" USING btree ("created_at");
  CREATE INDEX "memberships_tenant_idx" ON "memberships" USING btree ("tenant_id");
  CREATE INDEX "memberships_status_idx" ON "memberships" USING btree ("status");
  CREATE INDEX "memberships_to_refund_idx" ON "memberships" USING btree ("to_refund");
  CREATE INDEX "memberships_member_idx" ON "memberships" USING btree ("member_id");
  CREATE INDEX "memberships_ends_at_idx" ON "memberships" USING btree ("ends_at");
  CREATE INDEX "memberships_plan_idx" ON "memberships" USING btree ("plan_id");
  CREATE INDEX "memberships_renewal_of_idx" ON "memberships" USING btree ("renewal_of_id");
  CREATE UNIQUE INDEX "memberships_order_reference_idx" ON "memberships" USING btree ("order_reference");
  CREATE INDEX "memberships_updated_at_idx" ON "memberships" USING btree ("updated_at");
  CREATE INDEX "memberships_created_at_idx" ON "memberships" USING btree ("created_at");
  ALTER TABLE "payload_locked_documents_rels" ADD CONSTRAINT "payload_locked_documents_rels_membership_plans_fk" FOREIGN KEY ("membership_plans_id") REFERENCES "public"."membership_plans"("id") ON DELETE cascade ON UPDATE no action;
  ALTER TABLE "payload_locked_documents_rels" ADD CONSTRAINT "payload_locked_documents_rels_memberships_fk" FOREIGN KEY ("memberships_id") REFERENCES "public"."memberships"("id") ON DELETE cascade ON UPDATE no action;
  CREATE INDEX "payload_locked_documents_rels_membership_plans_id_idx" ON "payload_locked_documents_rels" USING btree ("membership_plans_id");
  CREATE INDEX "payload_locked_documents_rels_memberships_id_idx" ON "payload_locked_documents_rels" USING btree ("memberships_id");`);

  // Written by hand: what must hold even if the code is wrong. One payment awaited per person; one active first
  // membership per person (a renewal follows another membership); one active renewal per membership.
  await db.execute(sql`
  CREATE UNIQUE INDEX "memberships_one_pending_idx" ON "memberships" ("tenant_id", "member_id")
    WHERE "status" = 'pending_payment';
  CREATE UNIQUE INDEX "memberships_one_active_first_idx" ON "memberships" ("tenant_id", "member_id")
    WHERE "status" = 'active' AND "renewal_of_id" IS NULL;
  CREATE UNIQUE INDEX "memberships_one_active_renewal_idx" ON "memberships" ("renewal_of_id")
    WHERE "status" = 'active';
  ALTER TABLE "memberships" ADD CONSTRAINT "memberships_period_check" CHECK (
    CASE WHEN "status" IN ('active', 'expired')
      THEN "starts_at" IS NOT NULL AND "ends_at" IS NOT NULL AND "ends_at" > "starts_at" AND "paid_at" IS NOT NULL
      ELSE "starts_at" IS NULL AND "ends_at" IS NULL
    END);
  ALTER TABLE "memberships" ADD CONSTRAINT "memberships_refund_check"
    CHECK ("to_refund" IS NOT TRUE OR ("status" = 'cancelled' AND "paid_at" IS NOT NULL));
  ALTER TABLE "membership_plans" ADD CONSTRAINT "membership_plans_amount_check" CHECK ("amount_cents" > 0);
  ALTER TABLE "membership_plans" ADD CONSTRAINT "membership_plans_duration_check" CHECK ("duration_months" >= 1);`);
}

export async function down({ db, payload, req }: MigrateDownArgs): Promise<void> {
  await db.execute(sql`
   ALTER TABLE "membership_plans" DISABLE ROW LEVEL SECURITY;
  ALTER TABLE "memberships" DISABLE ROW LEVEL SECURITY;
  DROP TABLE "membership_plans" CASCADE;
  DROP TABLE "memberships" CASCADE;
  ALTER TABLE "payload_locked_documents_rels" DROP CONSTRAINT IF EXISTS "payload_locked_documents_rels_membership_plans_fk";
  
  ALTER TABLE "payload_locked_documents_rels" DROP CONSTRAINT IF EXISTS "payload_locked_documents_rels_memberships_fk";
  
  DROP INDEX "payload_locked_documents_rels_membership_plans_id_idx";
  DROP INDEX "payload_locked_documents_rels_memberships_id_idx";
  ALTER TABLE "site_settings" DROP COLUMN "features_membership";
  ALTER TABLE "payload_locked_documents_rels" DROP COLUMN "membership_plans_id";
  ALTER TABLE "payload_locked_documents_rels" DROP COLUMN "memberships_id";
  DROP TYPE "public"."enum_memberships_status";`);
}
