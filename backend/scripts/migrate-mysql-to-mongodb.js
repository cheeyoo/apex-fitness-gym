require('dotenv').config({ quiet: true });

const mysql = require('mysql2/promise');
const mongo = require('../config/mongo');
const atlasStore = require('../utils/atlasStore');
const ephemeralTables = new Set([
  'apex_auth_sessions',
  'apex_refresh_tokens',
  'apex_login_attempts',
]);

function quoteIdentifier(identifier) {
  if (!/^[A-Za-z0-9_]+$/.test(identifier)) {
    throw new Error(`Unexpected MySQL identifier: ${identifier}`);
  }
  return `\`${identifier}\``;
}

function primaryKeyValue(row, primaryKeys) {
  if (primaryKeys.length === 1) return row[primaryKeys[0]];
  return Object.fromEntries(primaryKeys.map((key) => [key, row[key]]));
}

async function loadTables(source) {
  const [tableRows] = await source.query('SHOW TABLES');
  if (!tableRows.length) {
    throw new Error('The configured MySQL database contains no tables.');
  }

  const tables = [];
  for (const tableRow of tableRows) {
    const tableName = Object.values(tableRow)[0];
    const identifier = quoteIdentifier(tableName);
    const [columns] = await source.query(`SHOW COLUMNS FROM ${identifier}`);
    const primaryKeys = columns
      .filter((column) => column.Key === 'PRI')
      .map((column) => column.Field);

    if (!primaryKeys.length) {
      throw new Error(`Cannot safely migrate table "${tableName}" without a primary key.`);
    }

    const [rows] = await source.query(`SELECT * FROM ${identifier}`);
    const documents = rows.map((row) => ({
      ...row,
      _id: primaryKeyValue(row, primaryKeys),
    }));

    tables.push({
      name: tableName,
      documents: ephemeralTables.has(tableName) ? [] : documents,
      sourceCount: rows.length,
      skippedEphemeralRecords: ephemeralTables.has(tableName) ? documents.length : 0,
    });
  }
  return tables;
}

async function inspectTarget(database, tables) {
  const collections = await database.listCollections({}, { nameOnly: true }).toArray();
  const existing = new Set(collections.map((collection) => collection.name));
  const counts = new Map();
  for (const { name } of tables) {
    counts.set(
      name,
      existing.has(name) ? await database.collection(name).countDocuments() : 0,
    );
  }
  return { existing, counts };
}

function safeErrorMessage(error) {
  let message = error.message || 'Unknown migration error.';
  for (const secret of [
    process.env.MONGODB_URI,
    process.env.MONGODB_PASSWORD,
    process.env.DB_PASSWORD,
  ]) {
    if (secret) message = message.split(secret).join('[redacted]');
  }
  return message;
}

async function main() {
  if (!process.env.DB_HOST || !process.env.DB_USER || !process.env.DB_NAME) {
    throw new Error('DB_HOST, DB_USER, and DB_NAME must be set for the MySQL source.');
  }

  const source = mysql.createPool({
    host: process.env.DB_HOST,
    port: Number(process.env.DB_PORT) || 3306,
    user: process.env.DB_USER,
    password: process.env.DB_PASSWORD,
    database: process.env.DB_NAME,
    waitForConnections: true,
    connectionLimit: 2,
    timezone: 'Z',
    supportBigNumbers: true,
    bigNumberStrings: true,
  });

  try {
    const tables = await loadTables(source);
    const database = await mongo.connect();
    const { counts: existingCounts } = await inspectTarget(database, tables);
    const recordTotal = tables.reduce((total, table) => total + table.documents.length, 0);
    const ephemeralTotal = tables.reduce(
      (total, table) => total + table.skippedEphemeralRecords,
      0,
    );

    console.log(
      `${process.argv.includes('--dry-run') ? 'DRY RUN: ' : ''}${tables.length} MySQL tables, ${recordTotal} records; Atlas database "${database.databaseName}".`,
    );
    for (const { name, documents, sourceCount } of tables) {
      console.log(
        `${name}: source=${sourceCount}, import=${documents.length}, target-before=${existingCounts.get(name) || 0}`,
      );
    }

    if (process.argv.includes('--dry-run')) {
      console.log(
        `Dry run complete. ${ephemeralTotal} ephemeral auth/session records will not be imported; no Atlas records were changed.`,
      );
      return;
    }

    for (const { name, documents } of tables) {
      const collection = database.collection(name);
      if (documents.length) {
        const operations = documents.map(({ _id, ...document }) => ({
          replaceOne: {
            filter: { _id },
            replacement: { _id, ...document },
            upsert: true,
          },
        }));
        await collection.bulkWrite(operations, { ordered: true });
      } else if (existingCounts.get(name) === 0) {
        await database.createCollection(name);
      }

      const migratedCount = await collection.countDocuments();
      const missingCount = await collection.countDocuments({
        _id: { $in: documents.map((document) => document._id) },
      });
      if (missingCount !== documents.length || migratedCount < documents.length) {
        throw new Error(
          `Post-migration verification failed for "${name}": expected ${documents.length} source documents, verified ${missingCount}.`,
        );
      }
    }
    await atlasStore.ensureIndexes();
    console.log(`Migration and record-count verification succeeded (${recordTotal} records).`);
    console.log('Source documents were upserted; target-only documents were preserved. The MySQL source was not modified.');
  } finally {
    await source.end();
    await mongo.close();
  }
}

main().catch((error) => {
  console.error('MySQL-to-MongoDB migration failed:', safeErrorMessage(error));
  process.exitCode = 1;
});
