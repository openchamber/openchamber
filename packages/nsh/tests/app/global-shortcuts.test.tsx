import { open, test } from "nsh/test";

const app = () => open("./global-shortcuts-app.tsx", { platform: "macos", width: 800, height: 600 });

test("mod+p toggles the Command Palette, as React's open_command_palette does", async () => {
  const shell = await app();
  await shell.waitFor("text:palette:false timeline:false board:false");
  await shell.keyboard.press("mod+p");
  await shell.waitFor("text:palette:true timeline:false board:false");
  await shell.keyboard.press("mod+p");
  await shell.waitFor("text:palette:false timeline:false board:false");
});

test("mod+k t opens the Conversation Timeline, as React's open_timeline_dialog does", async () => {
  const shell = await app();
  await shell.waitFor("text:palette:false timeline:false board:false");
  await shell.keyboard.press("mod+k");
  await shell.keyboard.press("t");
  await shell.waitFor("text:palette:false timeline:true board:false");
});

test("mod+k b toggles the source board, as React's toggle_source_board does", async () => {
  const shell = await app();
  await shell.waitFor("text:palette:false timeline:false board:false");
  await shell.keyboard.press("mod+k");
  await shell.keyboard.press("b");
  await shell.waitFor("text:palette:false timeline:false board:true");
  await shell.keyboard.press("mod+k");
  await shell.keyboard.press("b");
  await shell.waitFor("text:palette:false timeline:false board:false");
});

test("mod+k n toggles the prompt navigator panel, as React's toggle_prompt_navigator does", async () => {
  const shell = await app();
  await shell.waitFor("text:navigator:false");
  await shell.keyboard.press("mod+k");
  await shell.keyboard.press("n");
  await shell.waitFor("text:navigator:true");
  await shell.keyboard.press("mod+k");
  await shell.keyboard.press("n");
  await shell.waitFor("text:navigator:false");
});

test("mod+k h opens the keyboard shortcuts dialog with the live bindings, and Escape closes it over a declining Escape shortcut (abort_run), as React's open_help does", async () => {
  const shell = await app();
  await shell.waitFor("text:help:false");
  await shell.keyboard.press("mod+k");
  await shell.keyboard.press("h");
  await shell.waitFor("text:help:true");
  await shell.waitFor("text:Keyboard shortcuts");
  await shell.waitFor("text:Open command palette");
  await shell.waitFor("text:⌘ + P");
  await shell.keyboard.press("Escape");
  await shell.waitFor("text:help:false");
});

test("Escape closes a panel after it closed a dialog over it, though the shortcut bridge bound the key again in between", async () => {
  const shell = await app();
  await shell.waitFor("text:help:false");
  await shell.keyboard.press("mod+k");
  await shell.keyboard.press("h");
  await shell.waitFor("text:help:true");
  await shell.keyboard.press("Escape");
  await shell.waitFor("text:help:false");
  await shell.waitFor("text:panel:true");
  await shell.keyboard.press("Escape");
  await shell.waitFor("text:panel:false");
});

test("a component that registers a shortcut does not drop a waiting mod+k", async () => {
  const shell = await app();
  await shell.waitFor("text:palette:false timeline:false board:false");
  await shell.keyboard.press("mod+k");
  await shell.press("id:register");
  await shell.keyboard.press("t");
  await shell.waitFor("text:palette:false timeline:true board:false");
});

test("another key drops a waiting mod+k in a text field", async () => {
  const shell = await app();
  await shell.waitFor("text:navigator:false");
  await shell.type("id:field", "s");
  await shell.keyboard.press("mod+k");
  await shell.type("id:field", "so");
  await shell.keyboard.press("o");
  await shell.keyboard.press("n");
  await shell.waitFor("text:navigator:false");
});

test("Escape with mod+k waiting closes the dialog in front at once", async () => {
  const shell = await app();
  await shell.keyboard.press("mod+k");
  await shell.keyboard.press("h");
  await shell.waitFor("text:help:true");
  await shell.keyboard.press("mod+k");
  await shell.keyboard.press("Escape");
  await shell.waitFor("text:help:false");
});
