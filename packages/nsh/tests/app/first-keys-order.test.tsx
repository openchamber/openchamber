import { open, test } from "nsh/test";

const EARLY = "id:desktop-first-keys";

for (const platform of ["macos", "windows"] as const) {
  const start = (params: Record<string, string>) => open("./first-keys-order-app.tsx", { platform, width: 600, height: 300, clock: {}, host: { params } });

  test(`letters typed while the message field has not told of the first ones yet keep their order on ${platform}`, async () => {
    const app = await start({ saved: "kept ", late: "1" });
    await app.type(EARLY, "abcdefg");
    await app.host.send("composer");
    await app.waitFor("text:field:kept abcdefg|");
    await app.keyboard.press("h");
    await app.clock.runFor(200);
    await app.waitFor("text:field:kept abcdefgh|");
    await app.keyboard.press("i");
    await app.clock.runFor(200);
    await app.waitFor("text:field:kept abcdefghi|");
  });

  for (const saved of ["", "kept "]) {
    test(`letters typed into the message field while a click holds the handover back go after the early ones, after "${saved}", on ${platform}`, async () => {
      const app = await start({ saved });
      await app.type(EARLY, "zq");
      await app.dragAndHold("id:plain", { x: 0, y: 0 });
      await app.host.send("composer");
      await app.waitFor("text:composer|");
      await app.host.send("type", "ne");
      await app.waitFor(`text:field:${saved}ne|`);
      await app.drop();
      await app.clock.runFor(300);
      await app.waitFor(`text:field:${saved}zqne|`);
      await app.host.send("type", "w");
      await app.waitFor(`text:field:${saved}zqnew|`);
    });
  }

  for (const when of ["before", "after"]) {
    test(`letters typed into a selected draft while a click holds the handover back keep the draft, early ones typed ${when} the message field, on ${platform}`, async () => {
      const app = await start({ saved: "kept ", selected: "1" });
      if (when === "before") await app.type(EARLY, "zq");
      await app.dragAndHold("id:plain", { x: 0, y: 0 });
      await app.host.send("composer");
      await app.waitFor("text:composer|");
      if (when === "after") await app.type(EARLY, "zq");
      await app.host.send("type", "ne");
      await app.waitFor("text:field:kept ne|");
      await app.drop();
      await app.clock.runFor(300);
      await app.host.send("type", "w");
      await app.waitFor("text:field:kept zqnew|");
    });
  }

  test(`early letters go after the draft of another chat shown while a click holds the handover back on ${platform}`, async () => {
    const app = await start({ chats: "1" });
    await app.type(EARLY, "zq");
    await app.dragAndHold("id:plain", { x: 0, y: 0 });
    await app.host.send("composer");
    await app.waitFor("text:composer|");
    await app.host.send("chat", "kept ");
    await app.waitFor("text:field:kept |");
    await app.host.send("type", "ne");
    await app.waitFor("text:field:kept ne|");
    await app.drop();
    await app.clock.runFor(300);
    await app.host.send("type", "w");
    await app.waitFor("text:field:kept zqnew|");
  });

  for (const click of ["a", "no"]) {
    test(`a selected draft stays selected with ${click} click when nothing was typed early on ${platform}`, async () => {
      const app = await start({ saved: "kept ", selected: "1" });
      if (click === "a") await app.dragAndHold("id:plain", { x: 0, y: 0 });
      await app.host.send("composer");
      await app.waitFor("text:composer|");
      await app.host.send("type", "n");
      await app.waitFor("text:field:n|");
    });
  }

  if (platform === "macos") {
    test("letters are kept when the button is up between the window hearing of the focus and the message field telling of it on macOS", async () => {
      const app = await start({});
      for (const key of ["z", "q"]) await app.keyboard.press(key);
      await app.dragAndHold("id:plain", { x: 0, y: 0 });
      await app.host.send("composer");
      await app.waitFor("text:composer|");
      for (const key of ["n", "e"]) await app.keyboard.press(key);
      await app.drop();
      await app.clock.runFor(20);
      await app.host.send("focus-arrives");
      await app.clock.runFor(20);
      await app.host.send("focus-told");
      await app.clock.runFor(300);
      await app.host.send("type", "w");
      await app.waitFor("text:field:zqnew|");
    });

    for (const [end, told] of [["zqnew", true], ["w", false]] as const) {
      test(`letters are ${told ? "kept" : "dropped"} when the window hears of the focus before ${told ? "the message field" : "another field"} tells of it on macOS`, async () => {
        const app = await start({});
        for (const key of ["z", "q"]) await app.keyboard.press(key);
        await app.dragAndHold("id:plain", { x: 0, y: 0 });
        await app.host.send("composer");
        await app.waitFor("text:composer|");
        for (const key of ["n", "e"]) await app.keyboard.press(key);
        await app.host.send("focus-arrives");
        await app.clock.runFor(5);
        if (told) await app.host.send("focus-told");
        await app.drop();
        await app.clock.runFor(300);
        await app.host.send("type", "w");
        await app.waitFor(`text:field:${end}|`);
      });
    }
  }

  for (const [quiet, told] of [["0", "told"], ["1", "not told yet"]] as const) {
    test(`a letter that reaches the unseen field after the handover goes before the later ones, ${told}, on ${platform}`, async () => {
      const app = await start({ saved: "kept ", quiet });
      await app.type(EARLY, "send m");
      await app.host.send("composer");
      await app.waitFor("text:field:kept send m|");
      await app.host.send("type", " no");
      await app.waitFor("text:field:kept send m no|");
      await app.type(EARLY, "e");
      await app.waitFor("text:field:kept send me no|");
      await app.host.send("type", "w");
      await app.waitFor("text:field:kept send me now|");
    });

    test(`the first letter of all goes before the later ones when it comes after the handover, ${told}, on ${platform}`, async () => {
      const app = await start({ saved: "kept ", quiet });
      await app.waitFor(EARLY);
      await app.host.send("composer");
      await app.host.send("type", "b");
      await app.waitFor("text:field:kept b|");
      await app.type(EARLY, "a");
      await app.waitFor("text:field:kept ab|");
      await app.host.send("type", "c");
      await app.waitFor("text:field:kept abc|");
    });
  }
}
