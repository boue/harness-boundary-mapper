import { createRequire } from "node:module";
import { Ajv, type ErrorObject } from "ajv";
import type { Inventory } from "./types.js";

const require = createRequire(import.meta.url);
const schema = require("../schema/inventory.schema.json") as object;

const ajv = new Ajv({ allErrors: true, strict: false });
const validateInventory = ajv.compile(schema);

/**
 * Validates an inventory document against the published JSON Schema.
 */
export function assertValidInventory(inventory: Inventory): void {
  const valid = validateInventory(inventory);
  if (valid) return;
  const details = (validateInventory.errors ?? [])
    .map((error: ErrorObject) => `${error.instancePath || "/"} ${error.message ?? "invalid"}`)
    .join("; ");
  throw new Error(`Inventory failed JSON Schema validation: ${details}`);
}

/**
 * Returns schema validation errors without throwing.
 */
export function inventorySchemaErrors(inventory: unknown): ErrorObject[] {
  const valid = validateInventory(inventory);
  if (valid) return [];
  return [...(validateInventory.errors ?? [])];
}
