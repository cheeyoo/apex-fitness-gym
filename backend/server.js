require("dotenv").config();
const mongo = require("./config/mongo");
const atlasStore = require("./utils/atlasStore");
const { createApp } = require("./app");
const PORT = Number(process.env.PORT) || 5000;
async function start() {
  await atlasStore.ensureIndexes();
  createApp().listen(PORT, () => console.log(`Server running on port ${PORT} (MongoDB Atlas)`));
}

start().catch(async (error) => {
  console.error("Backend startup failed:", error.codeName || error.code || error.name);
  try {
    await mongo.close();
  } catch (closeError) {
    console.error("Atlas connection cleanup failed:", closeError.codeName || closeError.code || closeError.name);
  }
  process.exitCode = 1;
});
