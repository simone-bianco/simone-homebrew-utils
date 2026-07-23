import { CORE_ID } from "./constants.js";

const TRANSACTION_NAMESPACE = `[${CORE_ID}:Transaction]`;

function toArray(value) {
  if (Array.isArray(value)) return value;
  if (value == null) return [];
  return [value];
}

function cloneValue(value) {
  if (value === undefined) return undefined;
  if (typeof structuredClone === "function") return structuredClone(value);
  return JSON.parse(JSON.stringify(value));
}

function snapshotDocument(document) {
  if (!document) return null;
  if (typeof document.toObject === "function") return document.toObject();
  return cloneValue(document);
}

function isPlainObject(value) {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function flattenUpdate(update, prefix = "", output = {}) {
  if (!isPlainObject(update)) return output;
  for (const [key, value] of Object.entries(update)) {
    if (key === "_id") continue;
    const path = prefix ? `${prefix}.${key}` : key;
    if (isPlainObject(value) && !key.includes(".") && !key.startsWith("-=")) {
      flattenUpdate(value, path, output);
    } else {
      output[path] = value;
    }
  }
  return output;
}

function resolveRollbackPath(path) {
  const segments = path.split(".");
  const deleteIndex = segments.findIndex((segment) => segment.startsWith("-="));
  if (deleteIndex < 0) return path;
  segments[deleteIndex] = segments[deleteIndex].slice(2);
  return segments.join(".");
}

function getProperty(source, path) {
  return path.split(".").reduce((value, segment) => value?.[segment], source);
}

function buildDeleteKey(path) {
  const segments = path.split(".");
  const property = segments.pop();
  return [...segments, `-=${property}`].join(".");
}

function buildRollbackUpdate(document, update) {
  const source = document?._source ?? snapshotDocument(document) ?? {};
  const rollback = {};
  for (const path of Object.keys(flattenUpdate(update))) {
    const rollbackPath = resolveRollbackPath(path);
    const previous = getProperty(source, rollbackPath);
    if (previous === undefined) {
      rollback[buildDeleteKey(rollbackPath)] = null;
    } else {
      rollback[rollbackPath] = cloneValue(previous);
    }
  }
  return rollback;
}

function resolveCollection(collection) {
  return {
    parent: collection?.parent ?? null,
    documentName: collection?.documentName
      ?? collection?.documentClass?.documentName
      ?? collection?.documentClass?.metadata?.name
      ?? null,
  };
}

function resolveDocumentTarget(document) {
  return {
    parent: document?.parent ?? document?.collection?.parent ?? null,
    documentName: document?.documentName ?? document?.constructor?.documentName ?? document?.constructor?.metadata?.name ?? null,
    id: document?.id ?? document?._id ?? null,
  };
}

async function createEmbedded(parent, documentName, data, options = {}) {
  if (!parent || typeof parent.createEmbeddedDocuments !== "function" || !documentName) {
    throw new Error(`${TRANSACTION_NAMESPACE} Missing embedded collection create target`);
  }
  return toArray(await parent.createEmbeddedDocuments(documentName, data, options));
}

async function deleteEmbedded(parent, documentName, ids) {
  if (!parent || typeof parent.deleteEmbeddedDocuments !== "function" || !documentName) {
    throw new Error(`${TRANSACTION_NAMESPACE} Missing embedded collection delete target`);
  }
  return toArray(await parent.deleteEmbeddedDocuments(documentName, ids));
}

export class Transaction {
  constructor() {
    this.operations = [];
    this.committedOperations = [];
    this.rollbackIdMap = new Map();
  }

  addCreate(collection, data) {
    const { parent, documentName } = resolveCollection(collection);
    this.operations.push({ type: "create", parent, documentName, data: toArray(data) });
    return this;
  }

  addUpdate(document, update) {
    this.operations.push({
      type: "update",
      document,
      update: update ?? {},
      previous: buildRollbackUpdate(document, update ?? {}),
    });
    return this;
  }

  addDelete(document) {
    const { parent, documentName, id } = resolveDocumentTarget(document);
    this.operations.push({
      type: "delete",
      parent,
      documentName,
      id,
      snapshot: snapshotDocument(document),
    });
    return this;
  }

  async commit() {
    const results = [];
    this.committedOperations = [];
    this.rollbackIdMap.clear();

    try {
      for (const operation of this.operations) {
        if (operation.type === "create") {
          const created = await createEmbedded(operation.parent, operation.documentName, operation.data);
          this.committedOperations.push({
            type: "create",
            parent: operation.parent,
            documentName: operation.documentName,
            ids: created.map((document) => document?.id).filter(Boolean),
          });
          results.push(created);
          continue;
        }

        if (operation.type === "update") {
          const updated = await operation.document.update(operation.update);
          this.committedOperations.push({
            type: "update",
            document: operation.document,
            previous: operation.previous,
          });
          results.push(updated);
          continue;
        }

        if (operation.type === "delete") {
          if (!operation.id) throw new Error(`${TRANSACTION_NAMESPACE} Cannot delete an embedded document without an id`);
          const deleted = await deleteEmbedded(operation.parent, operation.documentName, [operation.id]);
          this.committedOperations.push({
            type: "delete",
            parent: operation.parent,
            documentName: operation.documentName,
            originalId: operation.id,
            snapshot: operation.snapshot,
          });
          results.push(deleted);
        }
      }
      return results;
    } catch (primaryError) {
      try {
        await this.rollback();
      } catch (rollbackError) {
        throw new AggregateError(
          [primaryError, rollbackError],
          `${TRANSACTION_NAMESPACE} Commit failed and rollback also failed`,
          { cause: primaryError }
        );
      }
      throw primaryError;
    }
  }

  async rollback() {
    const failures = [];

    for (let index = this.committedOperations.length - 1; index >= 0; index -= 1) {
      const operation = this.committedOperations[index];
      try {
        if (operation.type === "create") {
          if (operation.ids?.length) {
            await deleteEmbedded(operation.parent, operation.documentName, operation.ids);
          }
          continue;
        }

        if (operation.type === "update") {
          if (Object.keys(operation.previous ?? {}).length) {
            await operation.document.update(operation.previous);
          }
          continue;
        }

        if (operation.type === "delete" && operation.snapshot) {
          const recreated = await createEmbedded(
            operation.parent,
            operation.documentName,
            [operation.snapshot],
            { keepId: true }
          );
          const recreatedId = recreated[0]?.id ?? recreated[0]?._id ?? null;
          if (!recreatedId) throw new Error("Deleted document was not recreated");
          if (recreatedId !== operation.originalId) {
            this.rollbackIdMap.set(operation.originalId, recreatedId);
          }
        }
      } catch (error) {
        failures.push(`${operation.type}: ${error?.message ?? String(error)}`);
        console.error(`${TRANSACTION_NAMESPACE} Rollback step failed`, {
          type: operation.type,
          documentName: operation.documentName ?? operation.document?.documentName ?? null,
          error,
        });
      }
    }

    this.committedOperations = [];
    if (failures.length) {
      throw new Error(`${TRANSACTION_NAMESPACE} Rollback completed with failures: ${failures.join("; ")}`);
    }
  }
}
