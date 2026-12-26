ObjC.import("AppKit");

function run([action, ...files]) {
  const board = $.NSPasteboard.generalPasteboard;
  if (action === "count") return board.pasteboardItems.js.length;
  if (action === "save") {
    const items = board.pasteboardItems.js.map((item) => item.types.js.map((type) => {
      const data = item.dataForType(type);
      return [type.js, data.isNil() ? "" : data.base64EncodedStringWithOptions(0).js];
    }));
    return JSON.stringify(items);
  }
  const items = action === "files"
    ? files.map((file) => [["public.file-url", $.NSURL.fileURLWithPath(file).absoluteString.dataUsingEncoding($.NSUTF8StringEncoding)]])
    : JSON.parse($.NSString.stringWithContentsOfFileEncodingError(files[0], $.NSUTF8StringEncoding, null).js)
      .map((types) => types.map(([type, data]) => [type, $.NSData.alloc.initWithBase64EncodedStringOptions($(data), 0)]));
  board.clearContents;
  const written = $.NSMutableArray.alloc.init;
  for (const types of items) {
    const item = $.NSPasteboardItem.alloc.init;
    for (const [type, data] of types) item.setDataForType(data, $(type));
    written.addObject(item);
  }
  const ok = items.length === 0 || board.writeObjects(written);
  stayUntilTheLastItemIsStored();
  return ok;
}

function stayUntilTheLastItemIsStored() {
  $.NSRunLoop.currentRunLoop.runUntilDate($.NSDate.dateWithTimeIntervalSinceNow(1.5));
}
