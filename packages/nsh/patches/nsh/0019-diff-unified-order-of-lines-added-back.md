# base: unified order around a line a patch deletes and adds back

With a patch's hunks taken as written (`0014-diff-patch-lines`), a change can delete a line and add the same line back among other added lines. The unified layout listed all the change's deleted lines, then all its added lines, so the added lines before the re-added one came after the deleted line:

```
-        let previous = self.messages.insert(id.to_owned(), message);
+        self.bytes += message.text.len();
+        let previous = self.messages.insert(id.to_owned(), message);
```

A web diff view (Pierre's, React's chat) anchors on the lines the two sides share: the added lines before the shared one come first, then the shared line deleted and added, then the rest. The unified layout now does the same: between shared lines, deleted lines then added ones; each shared line as its deletion followed by its addition. A change with no shared lines is unchanged. Changes of more than 64 lines on a side keep the old order.
