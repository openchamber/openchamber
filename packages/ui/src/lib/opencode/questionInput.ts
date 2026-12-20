import { z } from "zod"

import type { ToolInput } from "./model"

const listOrOne = z.union([
  z.array(z.unknown()),
  z.record(z.string(), z.unknown()).transform((question) => [question]),
])

export const questionList = z.preprocess((value) => {
  const text = z.string().safeParse(value)
  if (!text.success) return value
  try {
    return z.json().parse(JSON.parse(text.data))
  } catch {
    return value
  }
}, listOrOne)

const askedOption = z.object({ label: z.string() })

const askedQuestion = z.object({
  question: z.string().catch(""),
  header: z.string().optional().catch(undefined),
  options: z
    .array(z.unknown())
    .catch([])
    .transform((options) => options.flatMap((option) => {
      const parsed = askedOption.safeParse(option)
      return parsed.success ? [parsed.data] : []
    })),
})

type AskedQuestion = z.infer<typeof askedQuestion>

const questionInput = z.object({ questions: questionList })

export const askedQuestions = (input: ToolInput | undefined): AskedQuestion[] => {
  const parsed = questionInput.safeParse(input)
  if (!parsed.success) return []
  return parsed.data.questions.flatMap((item) => {
    const question = askedQuestion.safeParse(item)
    return question.success ? [question.data] : []
  })
}
