import * as migration_20261125_185819_initial from "./20261125_185819_initial";
import * as migration_20261202_152704_tenants_pages_settings from "./20261202_152704_tenants_pages_settings";
import * as migration_20261203_130255_roles from "./20261203_130255_roles";
import * as migration_20261207_174747_email_jobs from "./20261207_174747_email_jobs";
import * as migration_20261207_231951_accounts from "./20261207_231951_accounts";
import * as migration_20261208_160000_rate_limits from "./20261208_160000_rate_limits";
import * as migration_20261210_152620_revalidate_job from "./20261210_152620_revalidate_job";
import * as migration_20261210_162953_site_features from "./20261210_162953_site_features";
import * as migration_20261227_233206_form_submissions from "./20261227_233206_form_submissions";
import * as migration_20261228_002221_catalogue from "./20261228_002221_catalogue";
import * as migration_20261228_003938_page_builder from "./20261228_003938_page_builder";
import * as migration_20261228_012801_public_sessions from "./20261228_012801_public_sessions";
import * as migration_20261228_014112_navigation_redirects from "./20261228_014112_navigation_redirects";
import * as migration_20261228_020503_news from "./20261228_020503_news";
import * as migration_20261228_144855_company_requests from "./20261228_144855_company_requests";
import * as migration_20261228_150103_commerce_core from "./20261228_150103_commerce_core";
import * as migration_20261228_153625_analytics_events from "./20261228_153625_analytics_events";
import * as migration_20261228_160337_official_documents from "./20261228_160337_official_documents";
import * as migration_20261228_163518_membership from "./20261228_163518_membership";
import * as migration_20261228_170000_page_counters from "./20261228_170000_page_counters";
import * as migration_20261228_180708_receipts from "./20261228_180708_receipts";
import * as migration_20261228_185934_donations from "./20261228_185934_donations";
import * as migration_20261228_194527_donation_receipts from "./20261228_194527_donation_receipts";
import * as migration_20261228_202518_company_orders from "./20261228_202518_company_orders";
import * as migration_20261228_211533_online_courses from "./20261228_211533_online_courses";
import * as migration_20261228_215742_pricing_rules from "./20261228_215742_pricing_rules";
import * as migration_20261229_000254_online_course_enrollments from "./20261229_000254_online_course_enrollments";
import * as migration_20261229_012158_invoices from "./20261229_012158_invoices";
import * as migration_20261229_024500_lesson_progress from "./20261229_024500_lesson_progress";
import * as migration_20261229_043123_course_reviews from "./20261229_043123_course_reviews";
import * as migration_20261229_054036_purchase_funnel from "./20261229_054036_purchase_funnel";
import * as migration_20261229_060815_bank_transfers from "./20261229_060815_bank_transfers";
import * as migration_20261229_064331_learning_events from "./20261229_064331_learning_events";
import * as migration_20261229_132840_transfer_recorded_at from "./20261229_132840_transfer_recorded_at";

export const migrations = [
  {
    up: migration_20261125_185819_initial.up,
    down: migration_20261125_185819_initial.down,
    name: "20261125_185819_initial",
  },
  {
    up: migration_20261202_152704_tenants_pages_settings.up,
    down: migration_20261202_152704_tenants_pages_settings.down,
    name: "20261202_152704_tenants_pages_settings",
  },
  {
    up: migration_20261203_130255_roles.up,
    down: migration_20261203_130255_roles.down,
    name: "20261203_130255_roles",
  },
  {
    up: migration_20261207_174747_email_jobs.up,
    down: migration_20261207_174747_email_jobs.down,
    name: "20261207_174747_email_jobs",
  },
  {
    up: migration_20261207_231951_accounts.up,
    down: migration_20261207_231951_accounts.down,
    name: "20261207_231951_accounts",
  },
  {
    up: migration_20261208_160000_rate_limits.up,
    down: migration_20261208_160000_rate_limits.down,
    name: "20261208_160000_rate_limits",
  },
  {
    up: migration_20261210_152620_revalidate_job.up,
    down: migration_20261210_152620_revalidate_job.down,
    name: "20261210_152620_revalidate_job",
  },
  {
    up: migration_20261210_162953_site_features.up,
    down: migration_20261210_162953_site_features.down,
    name: "20261210_162953_site_features",
  },
  {
    up: migration_20261227_233206_form_submissions.up,
    down: migration_20261227_233206_form_submissions.down,
    name: "20261227_233206_form_submissions",
  },
  {
    up: migration_20261228_002221_catalogue.up,
    down: migration_20261228_002221_catalogue.down,
    name: "20261228_002221_catalogue",
  },
  {
    up: migration_20261228_003938_page_builder.up,
    down: migration_20261228_003938_page_builder.down,
    name: "20261228_003938_page_builder",
  },
  {
    up: migration_20261228_012801_public_sessions.up,
    down: migration_20261228_012801_public_sessions.down,
    name: "20261228_012801_public_sessions",
  },
  {
    up: migration_20261228_014112_navigation_redirects.up,
    down: migration_20261228_014112_navigation_redirects.down,
    name: "20261228_014112_navigation_redirects",
  },
  {
    up: migration_20261228_020503_news.up,
    down: migration_20261228_020503_news.down,
    name: "20261228_020503_news",
  },
  {
    up: migration_20261228_144855_company_requests.up,
    down: migration_20261228_144855_company_requests.down,
    name: "20261228_144855_company_requests",
  },
  {
    up: migration_20261228_150103_commerce_core.up,
    down: migration_20261228_150103_commerce_core.down,
    name: "20261228_150103_commerce_core",
  },
  {
    up: migration_20261228_153625_analytics_events.up,
    down: migration_20261228_153625_analytics_events.down,
    name: "20261228_153625_analytics_events",
  },
  {
    up: migration_20261228_160337_official_documents.up,
    down: migration_20261228_160337_official_documents.down,
    name: "20261228_160337_official_documents",
  },
  {
    up: migration_20261228_163518_membership.up,
    down: migration_20261228_163518_membership.down,
    name: "20261228_163518_membership",
  },
  {
    up: migration_20261228_170000_page_counters.up,
    down: migration_20261228_170000_page_counters.down,
    name: "20261228_170000_page_counters",
  },
  {
    up: migration_20261228_180708_receipts.up,
    down: migration_20261228_180708_receipts.down,
    name: "20261228_180708_receipts",
  },
  {
    up: migration_20261228_185934_donations.up,
    down: migration_20261228_185934_donations.down,
    name: "20261228_185934_donations",
  },
  {
    up: migration_20261228_194527_donation_receipts.up,
    down: migration_20261228_194527_donation_receipts.down,
    name: "20261228_194527_donation_receipts",
  },
  {
    up: migration_20261228_202518_company_orders.up,
    down: migration_20261228_202518_company_orders.down,
    name: "20261228_202518_company_orders",
  },
  {
    up: migration_20261228_211533_online_courses.up,
    down: migration_20261228_211533_online_courses.down,
    name: "20261228_211533_online_courses",
  },
  {
    up: migration_20261228_215742_pricing_rules.up,
    down: migration_20261228_215742_pricing_rules.down,
    name: "20261228_215742_pricing_rules",
  },
  {
    up: migration_20261229_000254_online_course_enrollments.up,
    down: migration_20261229_000254_online_course_enrollments.down,
    name: "20261229_000254_online_course_enrollments",
  },
  {
    up: migration_20261229_012158_invoices.up,
    down: migration_20261229_012158_invoices.down,
    name: "20261229_012158_invoices",
  },
  {
    up: migration_20261229_024500_lesson_progress.up,
    down: migration_20261229_024500_lesson_progress.down,
    name: "20261229_024500_lesson_progress",
  },
  {
    up: migration_20261229_043123_course_reviews.up,
    down: migration_20261229_043123_course_reviews.down,
    name: "20261229_043123_course_reviews",
  },
  {
    up: migration_20261229_054036_purchase_funnel.up,
    down: migration_20261229_054036_purchase_funnel.down,
    name: "20261229_054036_purchase_funnel",
  },
  {
    up: migration_20261229_060815_bank_transfers.up,
    down: migration_20261229_060815_bank_transfers.down,
    name: "20261229_060815_bank_transfers",
  },
  {
    up: migration_20261229_064331_learning_events.up,
    down: migration_20261229_064331_learning_events.down,
    name: "20261229_064331_learning_events",
  },
  {
    up: migration_20261229_132840_transfer_recorded_at.up,
    down: migration_20261229_132840_transfer_recorded_at.down,
    name: "20261229_132840_transfer_recorded_at",
  },
];
