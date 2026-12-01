const SKILL = /^(?:please[ \t]+)?(?:(?:use|run)[ \t]+)?\$(?:blog-write|blog-rewrite|writing-pass|write-like-dom|smith-flow|service-page-writer|copywriting)(?=$|\s|[:,.!?](?![\w-]))/i;
const VERB = /^(?:please[ \t]+)?(?:write|rewrite|draft|edit|polish|shorten|revise|proofread)[ \t]+/i;
const MODIFIER = /(?:short|brief|new|existing|long|long-form|opening|closing|full|rough|first|final|fresh|punchy|updated|current|draft)/i;
const TARGET = /(?:blog(?:[ \t]+(?:posts?|paragraphs?|prose))?|(?:social(?:[ \t]+media)?|linkedin)[ \t]+posts?|marketing[ \t]+copy|video[ \t]+scripts?|article[ \t]+hooks?|press[ \t]+releases?|case[ \t]+stud(?:y|ies)|posts?|articles?|essays?|newsletters?|emails?|paragraphs?|introductions?|intros?|guides?|headlines?|prose)/i;
const AFTER = /(?=$|[:!?,;—–\n\r]|\.(?=$|\s)|[ \t]+[-–—](?=$|\s)|[ \t]+(?:about|for|to|on|in|from|using|based[ \t]+on|below|above|attached|with|that|which|so|as|into|without|and|but|or|while|if|when|before|after|until|by|of|down|up|out|here|there|please|more|less|shorter|longer|tighter|clearer|punchier|simpler|cleaner|stronger|sharper|better|like|making|keeping|cutting|removing|adding|explaining|covering|comparing|focusing|highlighting|summari[sz]ing|turning|showing|telling|asking|pitching|introducing)\b)/i;
const OBJECT = new RegExp(`^(?:(?:a|an|the|this|that|my|our|your)[ \\t]+)?(?:${MODIFIER.source}[ \\t]+)?${TARGET.source}${AFTER.source}`, 'i');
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
