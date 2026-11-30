import assert from 'node:assert/strict';
import { test } from 'node:test';

import { rewriteSelector } from './descendantVariants.mjs';

test('a group variant becomes a descendant selector', () => {
    assert.equal(rewriteSelector('.group-hover\\:opacity-100:is(:where(.group):hover *)'), ':where(.group):hover .group-hover\\:opacity-100');
    assert.equal(
        rewriteSelector('.group-hover\\/message\\:opacity-100:is(:where(.group\\/message):hover *)'),
        ':where(.group\\/message):hover .group-hover\\/message\\:opacity-100',
    );
    assert.equal(
        rewriteSelector('.group-open\\:rotate-90:is(:where(.group):is([open],:popover-open,:open) *)'),
        ':where(.group):is([open],:popover-open,:open) .group-open\\:rotate-90',
    );
});

test('pseudo-elements, later compounds and other conditions stay on the subject', () => {
    assert.equal(
        rewriteSelector('.a:is(:where(.group\\/t):hover *)::placeholder'),
        ':where(.group\\/t):hover .a::placeholder',
    );
    assert.equal(rewriteSelector('.a:is(:where(.group):hover *) > svg'), ':where(.group):hover .a > svg');
    assert.equal(
        rewriteSelector('.rtl\\:x:where(:dir(rtl),[dir=rtl],[dir=rtl] *):is(:where(.group\\/h):hover *)'),
        ':where(.group\\/h):hover .rtl\\:x:where(:dir(rtl),[dir=rtl],[dir=rtl] *)',
    );
});

test('variants nested in a selector list are rewritten in place', () => {
    assert.equal(
        rewriteSelector(':is(.m:is(:where(.group):hover *):where(:root[dir=rtl] *):dir(ltr),.m:is(:where(.group):hover *):dir(rtl))'),
        ':is(:where(.group):hover .m:where(:root[dir=rtl] *):dir(ltr),:where(.group):hover .m:dir(rtl))',
    );
    assert.equal(rewriteSelector('.a:is(:where(.g):hover *), .b'), ':where(.g):hover .a, .b');
});

test('selectors whose meaning would change are left alone', () => {
    for (const selector of [
        '.dark .a:is(:where(.group):hover *)',
        '.a:is(:where(.group):hover *):is(:where(.group\\/b):focus *)',
        '.a:where(:where(.group):hover *)',
        '.a:is(.b > .c *)',
        '.a:is(.b, .c *)',
        '.a\\:is(:where(.group):hover *)',
        '.plain > .rule',
    ]) assert.equal(rewriteSelector(selector), selector, selector);
});
