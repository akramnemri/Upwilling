import type { MigrateUpArgs, MigrateDownArgs } from "@payloadcms/db-postgres";
import { sql } from "@payloadcms/db-postgres";

// Catalogue of the academy (Task 6.1): `trainings` and `trainer-profiles`, with their versions. Generated, new tables
// only: nothing existing is changed except two columns added to Payload's own `payload_locked_documents_rels`.
// No data: the seed (local) or the staff create it.
export async function up({ db, payload, req }: MigrateUpArgs): Promise<void> {
  await db.execute(sql`
   CREATE TYPE "public"."enum_trainings_theme" AS ENUM('embeddedLinux', 'buildSystems', 'realTime', 'programming');
  CREATE TYPE "public"."enum_trainings_level" AS ENUM('beginner', 'intermediate', 'advanced');
  CREATE TYPE "public"."enum_trainings_format" AS ENUM('onSite', 'remote', 'hybrid');
  CREATE TYPE "public"."enum_trainings_status" AS ENUM('draft', 'published');
  CREATE TYPE "public"."enum__trainings_v_version_theme" AS ENUM('embeddedLinux', 'buildSystems', 'realTime', 'programming');
  CREATE TYPE "public"."enum__trainings_v_version_level" AS ENUM('beginner', 'intermediate', 'advanced');
  CREATE TYPE "public"."enum__trainings_v_version_format" AS ENUM('onSite', 'remote', 'hybrid');
  CREATE TYPE "public"."enum__trainings_v_version_status" AS ENUM('draft', 'published');
  CREATE TYPE "public"."enum__trainings_v_published_locale" AS ENUM('fr', 'en');
  CREATE TYPE "public"."enum_trainer_profiles_status" AS ENUM('draft', 'published');
  CREATE TYPE "public"."enum__trainer_profiles_v_version_status" AS ENUM('draft', 'published');
  CREATE TYPE "public"."enum__trainer_profiles_v_published_locale" AS ENUM('fr', 'en');
  CREATE TABLE "trainings" (
  	"id" serial PRIMARY KEY NOT NULL,
  	"tenant_id" integer,
  	"slug" varchar,
  	"theme" "enum_trainings_theme",
  	"level" "enum_trainings_level",
  	"format" "enum_trainings_format",
  	"duration_hours" numeric,
  	"on_quote" boolean DEFAULT false,
  	"price_excl_tax_cents" numeric,
  	"trainer_id" integer,
  	"updated_at" timestamp(3) with time zone DEFAULT now() NOT NULL,
  	"created_at" timestamp(3) with time zone DEFAULT now() NOT NULL,
  	"_status" "enum_trainings_status" DEFAULT 'draft'
  );
  
  CREATE TABLE "trainings_locales" (
  	"title" varchar,
  	"summary" varchar,
  	"objectives" jsonb,
  	"programme" jsonb,
  	"prerequisites" jsonb,
  	"id" serial PRIMARY KEY NOT NULL,
  	"_locale" "_locales" NOT NULL,
  	"_parent_id" integer NOT NULL
  );
  
  CREATE TABLE "_trainings_v" (
  	"id" serial PRIMARY KEY NOT NULL,
  	"parent_id" integer,
  	"version_tenant_id" integer,
  	"version_slug" varchar,
  	"version_theme" "enum__trainings_v_version_theme",
  	"version_level" "enum__trainings_v_version_level",
  	"version_format" "enum__trainings_v_version_format",
  	"version_duration_hours" numeric,
  	"version_on_quote" boolean DEFAULT false,
  	"version_price_excl_tax_cents" numeric,
  	"version_trainer_id" integer,
  	"version_updated_at" timestamp(3) with time zone,
  	"version_created_at" timestamp(3) with time zone,
  	"version__status" "enum__trainings_v_version_status" DEFAULT 'draft',
  	"created_at" timestamp(3) with time zone DEFAULT now() NOT NULL,
  	"updated_at" timestamp(3) with time zone DEFAULT now() NOT NULL,
  	"snapshot" boolean,
  	"published_locale" "enum__trainings_v_published_locale",
  	"latest" boolean
  );
  
  CREATE TABLE "_trainings_v_locales" (
  	"version_title" varchar,
  	"version_summary" varchar,
  	"version_objectives" jsonb,
  	"version_programme" jsonb,
  	"version_prerequisites" jsonb,
  	"id" serial PRIMARY KEY NOT NULL,
  	"_locale" "_locales" NOT NULL,
  	"_parent_id" integer NOT NULL
  );
  
  CREATE TABLE "trainer_profiles" (
  	"id" serial PRIMARY KEY NOT NULL,
  	"tenant_id" integer,
  	"name" varchar,
  	"slug" varchar,
  	"updated_at" timestamp(3) with time zone DEFAULT now() NOT NULL,
  	"created_at" timestamp(3) with time zone DEFAULT now() NOT NULL,
  	"_status" "enum_trainer_profiles_status" DEFAULT 'draft'
  );
  
  CREATE TABLE "trainer_profiles_locales" (
  	"headline" varchar,
  	"bio" jsonb,
  	"id" serial PRIMARY KEY NOT NULL,
  	"_locale" "_locales" NOT NULL,
  	"_parent_id" integer NOT NULL
  );
  
  CREATE TABLE "trainer_profiles_texts" (
  	"id" serial PRIMARY KEY NOT NULL,
  	"order" integer NOT NULL,
  	"parent_id" integer NOT NULL,
  	"path" varchar NOT NULL,
  	"text" varchar
  );
  
  CREATE TABLE "_trainer_profiles_v" (
  	"id" serial PRIMARY KEY NOT NULL,
  	"parent_id" integer,
  	"version_tenant_id" integer,
  	"version_name" varchar,
  	"version_slug" varchar,
  	"version_updated_at" timestamp(3) with time zone,
  	"version_created_at" timestamp(3) with time zone,
  	"version__status" "enum__trainer_profiles_v_version_status" DEFAULT 'draft',
  	"created_at" timestamp(3) with time zone DEFAULT now() NOT NULL,
  	"updated_at" timestamp(3) with time zone DEFAULT now() NOT NULL,
  	"snapshot" boolean,
  	"published_locale" "enum__trainer_profiles_v_published_locale",
  	"latest" boolean
  );
  
  CREATE TABLE "_trainer_profiles_v_locales" (
  	"version_headline" varchar,
  	"version_bio" jsonb,
  	"id" serial PRIMARY KEY NOT NULL,
  	"_locale" "_locales" NOT NULL,
  	"_parent_id" integer NOT NULL
  );
  
  CREATE TABLE "_trainer_profiles_v_texts" (
  	"id" serial PRIMARY KEY NOT NULL,
  	"order" integer NOT NULL,
  	"parent_id" integer NOT NULL,
  	"path" varchar NOT NULL,
  	"text" varchar
  );
  
  ALTER TABLE "payload_locked_documents_rels" ADD COLUMN "trainings_id" integer;
  ALTER TABLE "payload_locked_documents_rels" ADD COLUMN "trainer_profiles_id" integer;
  ALTER TABLE "trainings" ADD CONSTRAINT "trainings_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE set null ON UPDATE no action;
  ALTER TABLE "trainings" ADD CONSTRAINT "trainings_trainer_id_trainer_profiles_id_fk" FOREIGN KEY ("trainer_id") REFERENCES "public"."trainer_profiles"("id") ON DELETE set null ON UPDATE no action;
  ALTER TABLE "trainings_locales" ADD CONSTRAINT "trainings_locales_parent_id_fk" FOREIGN KEY ("_parent_id") REFERENCES "public"."trainings"("id") ON DELETE cascade ON UPDATE no action;
  ALTER TABLE "_trainings_v" ADD CONSTRAINT "_trainings_v_parent_id_trainings_id_fk" FOREIGN KEY ("parent_id") REFERENCES "public"."trainings"("id") ON DELETE set null ON UPDATE no action;
  ALTER TABLE "_trainings_v" ADD CONSTRAINT "_trainings_v_version_tenant_id_tenants_id_fk" FOREIGN KEY ("version_tenant_id") REFERENCES "public"."tenants"("id") ON DELETE set null ON UPDATE no action;
  ALTER TABLE "_trainings_v" ADD CONSTRAINT "_trainings_v_version_trainer_id_trainer_profiles_id_fk" FOREIGN KEY ("version_trainer_id") REFERENCES "public"."trainer_profiles"("id") ON DELETE set null ON UPDATE no action;
  ALTER TABLE "_trainings_v_locales" ADD CONSTRAINT "_trainings_v_locales_parent_id_fk" FOREIGN KEY ("_parent_id") REFERENCES "public"."_trainings_v"("id") ON DELETE cascade ON UPDATE no action;
  ALTER TABLE "trainer_profiles" ADD CONSTRAINT "trainer_profiles_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE set null ON UPDATE no action;
  ALTER TABLE "trainer_profiles_locales" ADD CONSTRAINT "trainer_profiles_locales_parent_id_fk" FOREIGN KEY ("_parent_id") REFERENCES "public"."trainer_profiles"("id") ON DELETE cascade ON UPDATE no action;
  ALTER TABLE "trainer_profiles_texts" ADD CONSTRAINT "trainer_profiles_texts_parent_fk" FOREIGN KEY ("parent_id") REFERENCES "public"."trainer_profiles"("id") ON DELETE cascade ON UPDATE no action;
  ALTER TABLE "_trainer_profiles_v" ADD CONSTRAINT "_trainer_profiles_v_parent_id_trainer_profiles_id_fk" FOREIGN KEY ("parent_id") REFERENCES "public"."trainer_profiles"("id") ON DELETE set null ON UPDATE no action;
  ALTER TABLE "_trainer_profiles_v" ADD CONSTRAINT "_trainer_profiles_v_version_tenant_id_tenants_id_fk" FOREIGN KEY ("version_tenant_id") REFERENCES "public"."tenants"("id") ON DELETE set null ON UPDATE no action;
  ALTER TABLE "_trainer_profiles_v_locales" ADD CONSTRAINT "_trainer_profiles_v_locales_parent_id_fk" FOREIGN KEY ("_parent_id") REFERENCES "public"."_trainer_profiles_v"("id") ON DELETE cascade ON UPDATE no action;
  ALTER TABLE "_trainer_profiles_v_texts" ADD CONSTRAINT "_trainer_profiles_v_texts_parent_fk" FOREIGN KEY ("parent_id") REFERENCES "public"."_trainer_profiles_v"("id") ON DELETE cascade ON UPDATE no action;
  CREATE INDEX "trainings_tenant_idx" ON "trainings" USING btree ("tenant_id");
  CREATE INDEX "trainings_slug_idx" ON "trainings" USING btree ("slug");
  CREATE INDEX "trainings_theme_idx" ON "trainings" USING btree ("theme");
  CREATE INDEX "trainings_trainer_idx" ON "trainings" USING btree ("trainer_id");
  CREATE INDEX "trainings_updated_at_idx" ON "trainings" USING btree ("updated_at");
  CREATE INDEX "trainings_created_at_idx" ON "trainings" USING btree ("created_at");
  CREATE INDEX "trainings__status_idx" ON "trainings" USING btree ("_status");
  CREATE UNIQUE INDEX "tenant_slug_1_idx" ON "trainings" USING btree ("tenant_id","slug");
  CREATE UNIQUE INDEX "trainings_locales_locale_parent_id_unique" ON "trainings_locales" USING btree ("_locale","_parent_id");
  CREATE INDEX "trainings_locales_parent_id_idx" ON "trainings_locales" USING btree ("_parent_id");
  CREATE INDEX "_trainings_v_parent_idx" ON "_trainings_v" USING btree ("parent_id");
  CREATE INDEX "_trainings_v_version_version_tenant_idx" ON "_trainings_v" USING btree ("version_tenant_id");
  CREATE INDEX "_trainings_v_version_version_slug_idx" ON "_trainings_v" USING btree ("version_slug");
  CREATE INDEX "_trainings_v_version_version_theme_idx" ON "_trainings_v" USING btree ("version_theme");
  CREATE INDEX "_trainings_v_version_version_trainer_idx" ON "_trainings_v" USING btree ("version_trainer_id");
  CREATE INDEX "_trainings_v_version_version_updated_at_idx" ON "_trainings_v" USING btree ("version_updated_at");
  CREATE INDEX "_trainings_v_version_version_created_at_idx" ON "_trainings_v" USING btree ("version_created_at");
  CREATE INDEX "_trainings_v_version_version__status_idx" ON "_trainings_v" USING btree ("version__status");
  CREATE INDEX "_trainings_v_created_at_idx" ON "_trainings_v" USING btree ("created_at");
  CREATE INDEX "_trainings_v_updated_at_idx" ON "_trainings_v" USING btree ("updated_at");
  CREATE INDEX "_trainings_v_snapshot_idx" ON "_trainings_v" USING btree ("snapshot");
  CREATE INDEX "_trainings_v_published_locale_idx" ON "_trainings_v" USING btree ("published_locale");
  CREATE INDEX "_trainings_v_latest_idx" ON "_trainings_v" USING btree ("latest");
  CREATE INDEX "version_tenant_version_slug_1_idx" ON "_trainings_v" USING btree ("version_tenant_id","version_slug");
  CREATE UNIQUE INDEX "_trainings_v_locales_locale_parent_id_unique" ON "_trainings_v_locales" USING btree ("_locale","_parent_id");
  CREATE INDEX "_trainings_v_locales_parent_id_idx" ON "_trainings_v_locales" USING btree ("_parent_id");
  CREATE INDEX "trainer_profiles_tenant_idx" ON "trainer_profiles" USING btree ("tenant_id");
  CREATE INDEX "trainer_profiles_slug_idx" ON "trainer_profiles" USING btree ("slug");
  CREATE INDEX "trainer_profiles_updated_at_idx" ON "trainer_profiles" USING btree ("updated_at");
  CREATE INDEX "trainer_profiles_created_at_idx" ON "trainer_profiles" USING btree ("created_at");
  CREATE INDEX "trainer_profiles__status_idx" ON "trainer_profiles" USING btree ("_status");
  CREATE UNIQUE INDEX "tenant_slug_2_idx" ON "trainer_profiles" USING btree ("tenant_id","slug");
  CREATE UNIQUE INDEX "trainer_profiles_locales_locale_parent_id_unique" ON "trainer_profiles_locales" USING btree ("_locale","_parent_id");
  CREATE INDEX "trainer_profiles_locales_parent_id_idx" ON "trainer_profiles_locales" USING btree ("_parent_id");
  CREATE INDEX "trainer_profiles_texts_order_parent" ON "trainer_profiles_texts" USING btree ("order","parent_id");
  CREATE INDEX "_trainer_profiles_v_parent_idx" ON "_trainer_profiles_v" USING btree ("parent_id");
  CREATE INDEX "_trainer_profiles_v_version_version_tenant_idx" ON "_trainer_profiles_v" USING btree ("version_tenant_id");
  CREATE INDEX "_trainer_profiles_v_version_version_slug_idx" ON "_trainer_profiles_v" USING btree ("version_slug");
  CREATE INDEX "_trainer_profiles_v_version_version_updated_at_idx" ON "_trainer_profiles_v" USING btree ("version_updated_at");
  CREATE INDEX "_trainer_profiles_v_version_version_created_at_idx" ON "_trainer_profiles_v" USING btree ("version_created_at");
  CREATE INDEX "_trainer_profiles_v_version_version__status_idx" ON "_trainer_profiles_v" USING btree ("version__status");
  CREATE INDEX "_trainer_profiles_v_created_at_idx" ON "_trainer_profiles_v" USING btree ("created_at");
  CREATE INDEX "_trainer_profiles_v_updated_at_idx" ON "_trainer_profiles_v" USING btree ("updated_at");
  CREATE INDEX "_trainer_profiles_v_snapshot_idx" ON "_trainer_profiles_v" USING btree ("snapshot");
  CREATE INDEX "_trainer_profiles_v_published_locale_idx" ON "_trainer_profiles_v" USING btree ("published_locale");
  CREATE INDEX "_trainer_profiles_v_latest_idx" ON "_trainer_profiles_v" USING btree ("latest");
  CREATE INDEX "version_tenant_version_slug_2_idx" ON "_trainer_profiles_v" USING btree ("version_tenant_id","version_slug");
  CREATE UNIQUE INDEX "_trainer_profiles_v_locales_locale_parent_id_unique" ON "_trainer_profiles_v_locales" USING btree ("_locale","_parent_id");
  CREATE INDEX "_trainer_profiles_v_locales_parent_id_idx" ON "_trainer_profiles_v_locales" USING btree ("_parent_id");
  CREATE INDEX "_trainer_profiles_v_texts_order_parent" ON "_trainer_profiles_v_texts" USING btree ("order","parent_id");
  ALTER TABLE "payload_locked_documents_rels" ADD CONSTRAINT "payload_locked_documents_rels_trainings_fk" FOREIGN KEY ("trainings_id") REFERENCES "public"."trainings"("id") ON DELETE cascade ON UPDATE no action;
  ALTER TABLE "payload_locked_documents_rels" ADD CONSTRAINT "payload_locked_documents_rels_trainer_profiles_fk" FOREIGN KEY ("trainer_profiles_id") REFERENCES "public"."trainer_profiles"("id") ON DELETE cascade ON UPDATE no action;
  CREATE INDEX "payload_locked_documents_rels_trainings_id_idx" ON "payload_locked_documents_rels" USING btree ("trainings_id");
  CREATE INDEX "payload_locked_documents_rels_trainer_profiles_id_idx" ON "payload_locked_documents_rels" USING btree ("trainer_profiles_id");`);
}

export async function down({ db, payload, req }: MigrateDownArgs): Promise<void> {
  await db.execute(sql`
   ALTER TABLE "trainings" DISABLE ROW LEVEL SECURITY;
  ALTER TABLE "trainings_locales" DISABLE ROW LEVEL SECURITY;
  ALTER TABLE "_trainings_v" DISABLE ROW LEVEL SECURITY;
  ALTER TABLE "_trainings_v_locales" DISABLE ROW LEVEL SECURITY;
  ALTER TABLE "trainer_profiles" DISABLE ROW LEVEL SECURITY;
  ALTER TABLE "trainer_profiles_locales" DISABLE ROW LEVEL SECURITY;
  ALTER TABLE "trainer_profiles_texts" DISABLE ROW LEVEL SECURITY;
  ALTER TABLE "_trainer_profiles_v" DISABLE ROW LEVEL SECURITY;
  ALTER TABLE "_trainer_profiles_v_locales" DISABLE ROW LEVEL SECURITY;
  ALTER TABLE "_trainer_profiles_v_texts" DISABLE ROW LEVEL SECURITY;
  DROP TABLE "trainings" CASCADE;
  DROP TABLE "trainings_locales" CASCADE;
  DROP TABLE "_trainings_v" CASCADE;
  DROP TABLE "_trainings_v_locales" CASCADE;
  DROP TABLE "trainer_profiles" CASCADE;
  DROP TABLE "trainer_profiles_locales" CASCADE;
  DROP TABLE "trainer_profiles_texts" CASCADE;
  DROP TABLE "_trainer_profiles_v" CASCADE;
  DROP TABLE "_trainer_profiles_v_locales" CASCADE;
  DROP TABLE "_trainer_profiles_v_texts" CASCADE;
  ALTER TABLE "payload_locked_documents_rels" DROP CONSTRAINT "payload_locked_documents_rels_trainings_fk";
  
  ALTER TABLE "payload_locked_documents_rels" DROP CONSTRAINT "payload_locked_documents_rels_trainer_profiles_fk";
  
  DROP INDEX "payload_locked_documents_rels_trainings_id_idx";
  DROP INDEX "payload_locked_documents_rels_trainer_profiles_id_idx";
  ALTER TABLE "payload_locked_documents_rels" DROP COLUMN "trainings_id";
  ALTER TABLE "payload_locked_documents_rels" DROP COLUMN "trainer_profiles_id";
  DROP TYPE "public"."enum_trainings_theme";
  DROP TYPE "public"."enum_trainings_level";
  DROP TYPE "public"."enum_trainings_format";
  DROP TYPE "public"."enum_trainings_status";
  DROP TYPE "public"."enum__trainings_v_version_theme";
  DROP TYPE "public"."enum__trainings_v_version_level";
  DROP TYPE "public"."enum__trainings_v_version_format";
  DROP TYPE "public"."enum__trainings_v_version_status";
  DROP TYPE "public"."enum__trainings_v_published_locale";
  DROP TYPE "public"."enum_trainer_profiles_status";
  DROP TYPE "public"."enum__trainer_profiles_v_version_status";
  DROP TYPE "public"."enum__trainer_profiles_v_published_locale";`);
}
