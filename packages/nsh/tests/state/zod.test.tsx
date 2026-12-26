import { describe, expect, test } from "nsh/test";
import { z } from "zod";

import { Contact, madeSchemas, Named, Numbers, Tree, When } from "./zod-declared";

const built = (schema: z.ZodType) => Object.getOwnPropertyNames(schema).includes("_zod");

describe("zod schemas", () => {
  test("a module declares are made on their first use", () => {
    expect(madeSchemas()).toBe(0);
    expect(Contact.safeParse({ name: "Ada", tags: ["a"] }).success).toBe(true);
    expect(madeSchemas()).toBe(1);
    expect(Contact.parse({ name: "Bo", tags: [] })).toEqual({ name: "Bo", tags: [] });
    expect(madeSchemas()).toBe(1);
  });

  test("a module declares are the schemas they stand for", () => {
    expect([Contact instanceof z.ZodObject, Named instanceof z.ZodType, Named instanceof z.ZodNumber]).toEqual([true, true, false]);
    expect([Named.description, Named.optional().description, Named.minLength]).toEqual(["a name", undefined, 1]);
    expect(z.array(Named).element).toBe(Named);
    expect(z.toJSONSchema(Contact).properties?.name).toEqual({ type: "string", minLength: 1, description: "a name" });
    expect([Numbers.one.parse("4"), Numbers.many[0].safeParse(-1).success]).toEqual([4, false]);
    expect(When.safeParse("now").error?.issues[0].code).toBe("invalid_type");
    const tree = { value: 1, children: [{ value: 2, children: [] }] };
    expect(Tree.parse(tree)).toEqual(tree);
  });

  test("are built on their first use", () => {
    z.object({ first: z.string().min(1).optional() });
    const name = z.string().min(2);
    const person = z.object({ name, age: z.number().optional() });
    expect([built(name), built(person)]).toEqual([false, false]);
    expect(person.def.type).toBe("object");
    expect(built(person)).toBe(false);
    expect(person.parse({ name: "Ada" })).toEqual({ name: "Ada" });
    expect([built(name), built(person)]).toEqual([true, true]);
    expect(person.safeParse({ name: "A" }).success).toBe(false);
  });

  test("keep the schema they were made from only for its description", () => {
    expect(z.string().trim().min(1)._zod.parent).toBe(undefined);
    const described = z.string().describe("words").min(4).max(9);
    expect([described.description, described.optional().description]).toEqual(["words", undefined]);
    expect(z.toJSONSchema(described)).toEqual({ $schema: "https://json-schema.org/draft/2020-12/schema", type: "string", description: "words", minLength: 4, maxLength: 9 });
  });

  test("parse and describe themselves the same every time a kind is made", () => {
    for (let round = 0; round < 3; round++) {
      const kinds = z.enum(["one", "two"]);
      expect([kinds.options, kinds.enum.one, z.array(kinds).element.type]).toEqual([["one", "two"], "one", "enum"]);
      expect([z.string() instanceof z.ZodString, z.string() instanceof z.ZodType, z.string() instanceof z.ZodNumber]).toEqual([true, true, false]);
      const { optional } = z.string().min(3);
      expect([optional().parse(undefined), optional().safeParse("ab").success]).toEqual([undefined, false]);
      expect(z.string().describe("words").min(4).max(9).minLength).toBe(4);
      expect(z.bigint().min(5n).safeParse(1n).success).toBe(false);
      const event = z.discriminatedUnion("type", [
        z.object({ type: z.literal("text"), text: z.string() }),
        z.object({ type: z.literal("count"), count: z.number().int().catch(7) }),
      ]);
      expect(event.parse({ type: "count", count: "many" })).toEqual({ type: "count", count: 7 });
      expect(event.safeParse({ type: "other" }).success).toBe(false);
      const Tree = z.object({ value: z.number(), get children() { return z.array(Tree); } });
      const tree = { value: 1, children: [{ value: 2, children: [] }] };
      expect(Tree.parse(tree)).toEqual(tree);
      expect(z.object({ kept: z.string(), left: z.string() }).pick({ kept: true }).extend({ size: z.coerce.number().max(9) }).parse({ kept: "a", left: "b", size: "4" }))
        .toEqual({ kept: "a", size: 4 });
      expect(z.string().refine((text) => text === "yes", "Say yes").safeParse("no").error?.issues[0].message).toBe("Say yes");
    }
  });
});
