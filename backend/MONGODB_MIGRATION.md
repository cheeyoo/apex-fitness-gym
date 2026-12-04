# Legacy MySQL-to-MongoDB import

**The current application runs on MongoDB Atlas.** This guide describes importing an existing legacy MySQL database. MySQL is not required for normal API startup, and importing is not a routine installation step. See the [project README](../README.md) for normal setup.

## Requirements

Configure the source `DB_HOST`, `DB_PORT`, `DB_USER`, `DB_PASSWORD`, and `DB_NAME`, and target `MONGODB_URI` and `MONGODB_DB` privately in `backend/.env`. Take an appropriate backup of the target before importing. Do not publish credentials or private database exports.

Run these from `backend`:

```powershell
npm run check:atlas
npm run migrate:mysql-to-mongodb:dry-run
```

Inspect the source, import, and target counts. The dry run does not change Atlas records. Only when the source and target are correct, run:

```powershell
npm run migrate:mysql-to-mongodb
```

## Import behavior

The script preserves source primary keys as MongoDB `_id` values and copies document fields. Image paths/URLs remain references; image files are not uploaded by this script. Ephemeral authentication/session records identified by the importer are excluded.

Source documents are upserted by `_id`: a matching target document is replaced with the source document, while target-only documents are preserved. It does not refuse nonempty target collections. Rerunning can therefore overwrite later changes to documents whose IDs overlap; review the source and target before rerunning.

The importer processes collections with ordered bulk writes, verifies source IDs/counts, and initializes indexes and counters. It is not one all-or-nothing transaction across the entire import; a failure can leave earlier collections imported. Inspect the results and restore/retry deliberately if needed. The MySQL source is not modified.

Normal API reads and writes continue to use Atlas. `npm run migrate` initializes Atlas indexes and counters; it does not import MySQL or seed an empty application catalog.
