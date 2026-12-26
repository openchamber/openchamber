import { z } from "zod";

let made = 0;

const counted = (): z.ZodString => {
  made += 1;
  return z.string();
};

export const madeSchemas = (): number => made;

export const Named = z.string().min(1).describe("a name");

export const Contact = z.object({ name: Named, tags: z.array(counted()) });

export const Numbers = { one: z.coerce.number(), many: [z.number().positive()] };

export const When = z.instanceof(Date);

export const Tree = z.object({ value: z.number(), get children() { return z.array(Tree); } });
