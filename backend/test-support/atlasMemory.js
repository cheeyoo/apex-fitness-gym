function matches(document, query = {}) {
  if (!document) return false;
  return Object.entries(query).every(([key, condition]) => {
    if (key === "$or") return condition.some((entry) => matches(document, entry));
    if (key === "$and") return condition.every((entry) => matches(document, entry));
    const value = document[key];
    if (
      condition &&
      typeof condition === "object" &&
      !(condition instanceof Date) &&
      !(condition instanceof RegExp) &&
      !Array.isArray(condition)
    ) {
      if (condition.$regex !== undefined) {
        const regex = condition.$regex instanceof RegExp
          ? condition.$regex
          : new RegExp(condition.$regex, condition.$options || "");
        return regex.test(String(value ?? ""));
      }
      return Object.entries(condition).every(([operator, expected]) => {
        if (operator === "$in") return expected.includes(value) || (value === undefined && expected.includes(null));
        if (operator === "$nin") return !expected.includes(value);
        if (operator === "$ne") return value !== expected;
        if (operator === "$gt") return value > expected;
        if (operator === "$gte") return value >= expected;
        if (operator === "$lt") return value < expected;
        if (operator === "$lte") return value <= expected;
        if (operator === "$exists") return (value !== undefined) === expected;
        if (operator === "$options") return true;
        return false;
      });
    }
    if (condition instanceof RegExp) return condition.test(String(value ?? ""));
    return value === condition || (condition === null && value === undefined);
  });
}

function project(document, projection) {
  if (!document) return null;
  if (!projection) return document;
  const included = Object.entries(projection)
    .filter(([, value]) => value === 1)
    .map(([key]) => key);
  if (!included.length) return document;
  return Object.fromEntries(included
    .filter((key) => document[key] !== undefined)
    .map((key) => [key, document[key]]));
}

function createMemoryAtlas(state) {
  const events = [];
  for (const documents of Object.values(state)) {
    if (!Array.isArray(documents)) continue;
    for (const document of documents)
      if (document._id === undefined && document.id !== undefined)
        document._id = document.id;
  }
  const database = {
    collection(name) {
      if (!state[name]) state[name] = [];
      const documents = state[name];
      function selected(query, sort) {
        const found = documents.filter((document) => matches(document, query));
        if (sort) {
          const fields = Object.entries(sort);
          found.sort((left, right) => {
            for (const [field, direction] of fields) {
              const a = left[field] ?? 0;
              const b = right[field] ?? 0;
              if (a < b) return -direction;
              if (a > b) return direction;
            }
            return 0;
          });
        }
        return found;
      }
      return {
        find(query = {}, options = {}) {
          events.push({ collection: name, method: "find", query });
          let sort = options.sort;
          let limit;
          const cursor = {
            sort(value) { sort = value; return cursor; },
            limit(value) { limit = value; return cursor; },
            collation() { return cursor; },
            async toArray() {
              let found = selected(query, sort);
              if (limit != null) found = found.slice(0, limit);
              return found.map((document) => project(document, options.projection));
            },
          };
          return cursor;
        },
        async findOne(query = {}, options = {}) {
          events.push({ collection: name, method: "findOne", query });
          return project(selected(query, options.sort)[0] || null, options.projection);
        },
        async insertOne(document) {
          events.push({ collection: name, method: "insertOne", document });
          if (document._id !== undefined && documents.some((entry) => entry._id === document._id))
            throw Object.assign(new Error("duplicate key"), { code: 11000 });
          documents.push(document);
          return { insertedId: document._id };
        },
        async deleteMany(query = {}) {
          const matchesToDelete = selected(query);
          for (const item of matchesToDelete) documents.splice(documents.indexOf(item), 1);
          return { deletedCount: matchesToDelete.length };
        },
        async deleteOne(query = {}) {
          const found = selected(query)[0];
          if (!found) return { deletedCount: 0 };
          documents.splice(documents.indexOf(found), 1);
          return { deletedCount: 1 };
        },
        async updateOne(query, update, options = {}) {
          events.push({ collection: name, method: "updateOne", query, update });
          let found = selected(query)[0];
          if (!found && options.upsert) {
            found = Object.fromEntries(Object.entries(query).filter(([, value]) =>
              value == null || typeof value !== "object"));
            Object.assign(found, update.$setOnInsert || {});
            documents.push(found);
          }
          if (!found) return { matchedCount: 0, modifiedCount: 0 };
          Object.assign(found, update.$set || {});
          if (
            name === "memberships" &&
            update.$set?.status === "active" &&
            "activations" in state
          ) state.activations++;
          for (const [key, value] of Object.entries(update.$inc || {})) {
            found[key] = (Number(found[key]) || 0) + value;
            if (name === "products" && key === "stock" && "stock" in state) {
              state.stock = found.stock;
              if (value < 0 && "stockDebits" in state) state.stockDebits++;
              if (value > 0 && "stockCredits" in state) state.stockCredits++;
            }
          }
          return { matchedCount: 1, modifiedCount: 1, upsertedId: found._id };
        },
        async updateMany(query, update) {
          const found = selected(query);
          for (const document of found) {
            Object.assign(document, update.$set || {});
            for (const [key, value] of Object.entries(update.$inc || {}))
              document[key] = (Number(document[key]) || 0) + value;
          }
          return { matchedCount: found.length, modifiedCount: found.length };
        },
        async countDocuments(query = {}) {
          return selected(query).length;
        },
        async createIndex() { return "test-index"; },
      };
    },
  };
  let nextIds = new Map();
  for (const [name, documents] of Object.entries(state)) {
    if (!Array.isArray(documents)) continue;
    const numericIds = documents.map((item) => Number(item.id ?? item._id)).filter(Number.isSafeInteger);
    nextIds.set(name, Math.max(0, ...numericIds));
  }
  let transactionQueue = Promise.resolve();
  return {
    database,
    events,
    collection: async (name) => database.collection(name),
    nextId: async (name) => {
      const currentMax = (state[name] || [])
        .map((item) => Number(item.id ?? item._id))
        .filter(Number.isSafeInteger)
        .reduce((max, value) => Math.max(max, value), 0);
      const id = Math.max(nextIds.get(name) || 0, currentMax) + 1;
      nextIds.set(name, id);
      return id;
    },
    async withTransaction(action) {
      const previous = transactionQueue;
      let release;
      transactionQueue = new Promise(resolve => { release = resolve; });
      await previous;
      const snapshot = structuredClone(state);
      const originalArrays = new Map(
        Object.entries(state).filter(([, value]) => Array.isArray(value)),
      );
      try {
        return await action({ database, session: { inTransaction: () => true } });
      } catch (error) {
        for (const key of Object.keys(state))
          if (!Object.hasOwn(snapshot, key)) delete state[key];
        for (const [key, value] of Object.entries(snapshot)) {
          const original = originalArrays.get(key);
          if (original && Array.isArray(value)) {
            original.splice(0, original.length, ...structuredClone(value));
            state[key] = original;
          } else {
            state[key] = structuredClone(value);
          }
        }
        throw error;
      } finally {
        release();
      }
    },
  };
}

module.exports = { createMemoryAtlas };
