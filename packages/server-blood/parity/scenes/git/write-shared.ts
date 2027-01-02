const BASE_FIRST = 'ef7d7829a4de633432810f8dcc3f2a72c11318d7';
const BASE_SECOND = '4d864a0c84f70459610de0734e50327593db65a6';
const BASE_THIRD = '2a9fe449d6256480427f55f20950241844e02d9c';
const BASE_TOPIC = '7277ab1401164964c85d7d8eda1b42e781dc210a';
const CHANGES_BASE = 'bb890c54fd41c44c1e3ab54ada0dc8549aa0bd04';
const CONFLICT_FEATURE = 'e9de0e54fb83e6958ffe433b51109ab955e3424e';
const INTEGRATE_CLEAN = '9a40415cbdf06615d8b817acffabcabca20ca722';
const INTEGRATE_TASK_ONE = '0a5f9a4fbd46b4c53d5cb8fab25338dffedf3866';
const INTEGRATE_TASK_TWO = 'b3a06ba5880f4edd7df40e613806701aac04623f';
const STASH = '289176bccaabdc7b8ca86864393a28e868581c6a';
const STASH_TWO_FIRST = 'ebc7319a17066b97ff42e40d9b0de42012f0a9e8';
const STASH_TWO_SECOND = 'd770452492d3347e4a592f010e67c9bdb387b286';
const STASH_CONFLICT = '34c661ce86f39e0c452202f47580f24a669e3dd5';
const MISSING_HASH = 'ffffffffffffffffffffffffffffffffffffffff';

const PATCH_FIRST = `diff --git a/lines.txt b/lines.txt
index b4b87771a5dcaad1d6a1cf6fde67e456f48a014e..0ad48e25975e68a7047d9272039d67c3babf1908 100644
--- a/lines.txt
+++ b/lines.txt
@@ -1,5 +1,5 @@
 line0
-line1
+FIRST
 line2
 line3
 line4
`;
const PATCH_OTHER = PATCH_FIRST.replace('+FIRST', '+OTHER');
const PATCH_NO_HUNK = `diff --git a/lines.txt b/lines.txt
--- a/lines.txt
+++ b/lines.txt
`;
const PROFILE = { id: 'author-one', name: 'Work', userName: 'Author One', userEmail: 'author@example.test' };
const PROFILE_EDIT = { id: 'canon-edit', name: 'Canon', userName: 'Canon User', userEmail: 'canon@example.test' };
const PROFILE_DEL = { id: 'canon-del', name: 'Delete', userName: 'Delete Me', userEmail: 'delete@example.test' };

export { BASE_FIRST, BASE_SECOND, BASE_THIRD, BASE_TOPIC, CHANGES_BASE, CONFLICT_FEATURE, INTEGRATE_CLEAN, INTEGRATE_TASK_ONE, INTEGRATE_TASK_TWO, STASH, STASH_TWO_FIRST, STASH_TWO_SECOND, STASH_CONFLICT, MISSING_HASH, PATCH_FIRST, PATCH_OTHER, PATCH_NO_HUNK, PROFILE, PROFILE_EDIT, PROFILE_DEL };
