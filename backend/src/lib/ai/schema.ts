import { z } from "zod";

type Rules = Record<string, unknown>;
const list = (x: unknown) => (Array.isArray(x) ? (x as Rules[]) : []);
const maybeNull = (x: Rules): boolean => x.type === "null" || (Array.isArray(x.type) && x.type.includes("null")) || list(x.anyOf).some(maybeNull);

/** Limits that not every company understands. They go into the description, and zod checks the answer anyway. */
const inWords = (r: Rules): string => {
  const [min, max] = [r.minimum ?? r.minItems ?? r.minLength, r.maximum ?? r.maxItems ?? r.maxLength].map((n) => (typeof n === "number" && Number.isSafeInteger(n) && Math.abs(n) === Number.MAX_SAFE_INTEGER ? undefined : n));
  const what = r.type === "array" ? " entries" : r.type === "string" ? " characters" : "";
  if (min !== undefined && max !== undefined) return `From ${min} to ${max}${what}.`;
  return min !== undefined ? `At least ${min}${what}.` : max !== undefined ? `At most ${max}${what}.` : "";
};

function plain(r: Rules, everyField: boolean): Rules {
  const description = [r.description, inWords(r)].filter(Boolean).join(" ");
  const about = description ? { description } : {};
  if (r.anyOf || r.oneOf) return { anyOf: list(r.anyOf ?? r.oneOf).map((x) => plain(x, everyField)), ...about };
  if (r.enum) return { type: r.type ?? "string", enum: r.enum, ...about };
  if (r.const !== undefined) return { type: typeof r.const, enum: [r.const], ...about };
  if (r.type === "array") return { type: "array", items: plain(r.items as Rules, everyField), ...about };
  if (r.type !== "object") return { type: r.type, ...about };
  const required = (r.required ?? []) as string[];
  const properties = Object.fromEntries(
    Object.entries((r.properties ?? {}) as Record<string, Rules>).map(([name, p]) => {
      const field = plain(p, everyField);
      if (!everyField || required.includes(name) || maybeNull(field)) return [name, field];
      const { description: d, ...rest } = field;
      return [name, { anyOf: [rest, { type: "null" }], ...(d ? { description: d } : {}) }];
    }),
  );
  return { type: "object", properties, required: everyField ? Object.keys(properties) : required, additionalProperties: false, ...about };
}

/** A zod form in the part of JSON Schema that every company reads. With `everyField`, a field that may be left out has to be there and may be null. */
export const jsonRules = (schema: z.ZodType, everyField = false): Rules => plain(z.toJSONSchema(schema, { reused: "inline" }) as Rules, everyField);

/** Takes out the nulls that only stand for "left out", so the answer fits the form again. */
export function withoutBlanks(schema: z.ZodType, answer: unknown): unknown {
  const tidy = (r: Rules | undefined, value: unknown): unknown => {
    if (!r || value === null || typeof value !== "object") return value;
    const options = list(r.anyOf ?? r.oneOf);
    if (options.length) return tidy(options.find((o) => o.type === (Array.isArray(value) ? "array" : "object")), value);
    if (Array.isArray(value)) return value.map((v) => tidy(r.items as Rules, v));
    const required = (r.required ?? []) as string[];
    const fields = (r.properties ?? {}) as Record<string, Rules>;
    return Object.fromEntries(Object.entries(value).filter(([k, v]) => v !== null || required.includes(k)).map(([k, v]) => [k, tidy(fields[k], v)]));
  };
  return tidy(z.toJSONSchema(schema, { reused: "inline" }) as Rules, answer);
}
