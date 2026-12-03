require("dotenv").config({ quiet: true });
const mongo = require("../config/mongo");

async function main() {
  try {
    const database = await mongo.connect();
    const result = await database
      .collection("coach_applications")
      .updateMany(
        { certifications: { $exists: false } },
        { $set: { certifications: null } },
      );
    console.log(
      `Atlas coach application schema is ready (${result.modifiedCount} document(s) updated).`,
    );
  } finally {
    await mongo.close();
  }
}

main().catch((error) => {
  console.error("Coach application migration failed:", error.codeName || error.code || error.name);
  process.exitCode = 1;
});
