const SKILL = /^(?:please[ \t]+)?(?:(?:use|run)[ \t]+)?\$(?:blog-write|blog-rewrite|writing-pass|write-like-dom|smith-flow|service-page-writer|copywriting)(?=$|\s|[:,.!?](?![\w-]))/i;
const VERB = /^(?:please[ \t]+)?(?:write|rewrite|draft|edit|polish|shorten|revise|proofread)[ \t]+/i;
const OBJECT = /^(?:(?:a|an|the|this|that|my|our|your)[ \t]+)?(?:(?:short|brief|new|existing)[ \t]+)?(?:blog(?:[ \t]+(?:post|paragraph))?|(?:social(?:[ \t]+media)?|linkedin)[ \t]+post|marketing[ \t]+copy|video[ \t]+script|article[ \t]+hook|press[ \t]+release|case[ \t]+study|posts?|articles?|essays?|newsletters?|emails?|paragraphs?|introductions?|intros?|guides?|headlines?)(?=$|[:!?,;\n\r]|\.(?=$|\s)|[ \t]+(?:about|for|to|on|in|from|using|based[ \t]+on|below|above|attached|with|that|which)\b)/i;
const REVISION = /^(?:please[ \t]+)?(?:make it (?:shorter|longer|clearer|tighter|more (?:conversational|concise|direct|formal|informal))|(?:tighten|shorten|rewrite|revise|polish|proofread) it|try again|continue)(?:,?[ \t]+please)?[.!?]?$/i;

export const isWritingRequest = (text: string) => {
  const instruction = text.trim();
  const verb = VERB.exec(instruction);
  return SKILL.test(instruction) || Boolean(verb && OBJECT.test(instruction.slice(verb[0].length)));
};

export const isWritingRevision = (text: string) => {
  const instruction = text.trim();
  return instruction.length <= 240 && REVISION.test(instruction);
};

export const continuesWriting = (userTexts: readonly string[], wasWriting: boolean) => {
  const task = userTexts.findLast((text) => text.trim() && !isWritingRevision(text));
  return task ? isWritingRequest(task) : wasWriting;
};
