import { createRequire } from "node:module";
import { Ajv, type ErrorObject } from "ajv";

const require = createRequire(import.meta.url);
const censusSchema = require("../../schema/host-census.schema.json") as object;
const diffSchema = require("../../schema/host-diff.schema.json") as object;

const ajv = new Ajv({ allErrors: true, strict: false });
const validateCensus = ajv.compile(censusSchema);
const validateDiff = ajv.compile(diffSchema);

function messages(errors: ErrorObject[] | null | undefined): string[] {
  return (errors ?? []).map((error) => `${error.instancePath || "/"} ${error.message ?? "invalid"}`);
}

/**
 * Schema errors for a host census. The messages are for tests.
 * Command output must not print them, because they can echo field values.
 */
export function hostCensusSchemaErrors(value: unknown): string[] {
  if (validateCensus(value)) return [];
  return messages(validateCensus.errors);
}

/**
 * Schema errors for a host diff. The messages are for tests.
 */
export function hostDiffSchemaErrors(value: unknown): string[] {
  if (validateDiff(value)) return [];
  return messages(validateDiff.errors);
}
