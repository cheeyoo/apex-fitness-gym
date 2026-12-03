const { MongoClient } = require('mongodb');
const dns = require('node:dns');

let client;
let connecting;

function databaseName() {
  return process.env.MONGODB_DB || 'apex_fitness';
}

async function connect() {
  if (!process.env.MONGODB_URI) {
    throw new Error('MONGODB_URI is missing from the backend environment.');
  }
  let uri = process.env.MONGODB_URI;
  if (uri.includes('<password>')) {
    if (!process.env.MONGODB_PASSWORD) {
      throw new Error('Set MONGODB_PASSWORD in the backend .env file.');
    }
    uri = uri.replace('<password>', encodeURIComponent(process.env.MONGODB_PASSWORD));
  }
  if (!client) {
    // Optional process-only resolver override for local DNS services that reject SRV.
    if (process.env.MONGODB_DNS_SERVERS) {
      dns.setServers(process.env.MONGODB_DNS_SERVERS.split(',').map((value) => value.trim()).filter(Boolean));
    }
    client = new MongoClient(uri, {
      maxPoolSize: 10,
      serverSelectionTimeoutMS: 15000,
      connectTimeoutMS: 10000,
    });
  }
  if (!connecting) {
    connecting = client.connect().catch((error) => {
      connecting = null;
      throw error;
    });
  }
  await connecting;
  return client.db(databaseName());
}

async function ping() {
  const db = await connect();
  await db.command({ ping: 1 });
  return { database: databaseName(), status: 'success' };
}

async function getClient() {
  await connect();
  return client;
}

async function close() {
  if (client) await client.close();
  client = null;
  connecting = null;
}

module.exports = { connect, getClient, ping, close, databaseName };
