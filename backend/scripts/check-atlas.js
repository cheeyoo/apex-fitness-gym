require('dotenv').config({ quiet: true });
const mongo = require('../config/mongo');

(async () => {
  try {
    const result = await mongo.ping();
    console.log(`Atlas connection verified (${result.database}). No records were changed.`);
  } catch (error) {
    // Connection errors can include credentials or network details: do not dump the URI.
    console.error('Atlas connection failed:', error.codeName || error.code || error.name);
    if (/auth(?:entication)?|bad auth/i.test(error.message || '')) {
      console.error('The cluster was reached, but it rejected the database username or password.');
    }
    console.error('Check backend MONGODB_URI / MONGODB_PASSWORD, database-user credentials, and the Atlas IP access list.');
    process.exitCode = 1;
  } finally {
    await mongo.close();
  }
})();
