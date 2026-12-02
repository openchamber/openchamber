const USER_STATE_QUALIFIER = /(^|\s)(is:(open|closed|merged|unmerged|answered|unanswered)|state:\S+)/i;
export const USER_PEOPLE_QUALIFIERS = /(?:^|\s)(?:assignee|author|mentions|review-requested|reviewed-by):\S+/i;

export const searchTextNamesState = (text: string): boolean => USER_STATE_QUALIFIER.test(text.trim());
