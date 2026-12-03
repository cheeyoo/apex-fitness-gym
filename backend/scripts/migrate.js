require("dotenv").config({ quiet: true });
const mongo = require("../config/mongo");
const atlasStore = require("../utils/atlasStore");

async function main() {
  try {
    await atlasStore.ensureIndexes();
    console.log(`Atlas indexes and ID counters are ready (${mongo.databaseName()}).`);
  } finally {
    await mongo.close();
  }
}

main().catch((error) => {
  console.error("Atlas migration failed:", error.codeName || error.code || error.name);
  process.exitCode = 1;
});
