import * as migration_20261125_185819_initial from "./20261125_185819_initial";
import * as migration_20261202_152704_tenants_pages_settings from "./20261202_152704_tenants_pages_settings";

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
];
