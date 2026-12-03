# MongoDB migration

The backend currently runs on MySQL. The migration script copies MySQL tables
into collections in the database selected by `MONGODB_DB`; it does not switch
the API to MongoDB. MySQL remains unchanged and is still the live application
database until the routes and data-access logic are converted separately.

The importer preserves each row's original fields and primary key as MongoDB's
`_id`. Composite primary keys are stored as an object in `_id`. Dates, JSON
values, decimal strings, and binary fields are passed through to the MongoDB
driver, and foreign-key ID fields remain in the documents. Image URLs and paths
are copied as references; the image files themselves are not moved.

## Run

1. Keep the existing MySQL connection settings in the backend `.env`.
2. Set `MONGODB_URI` and `MONGODB_DB` privately in that same `.env`.
3. Check connectivity and table counts without writing data:

   ```sh
   npm run check:atlas
   npm run migrate:mysql-to-mongodb:dry-run
   ```

4. If the dry run shows the expected source database and counts, copy and
   verify the records:

   ```sh
   npm run migrate:mysql-to-mongodb
   ```

The importer aborts if a matching target collection already has documents. It
copies all tables in one Atlas transaction and verifies the row count in every
collection. It does not drop collections or alter the MySQL source. Keep a
separate database backup before migration; do not put Atlas credentials in
source control or share the connection string.

After import, the application still reads and writes MySQL. Do not remove the
MySQL configuration or assume the Atlas copy is live until the backend API has
been converted and tested against MongoDB.
