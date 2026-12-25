import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { cp, mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { basename, dirname, join, resolve } from "node:path";

import { named, pause, says } from "./drive.mjs";

const SENTENCE = "Please add a test for the retry button.";
const HEARD = /add a test for the retry/i;
const MODEL_TIMEOUT = 600_000;
const field = (element) => element.role === "AXTextArea" && !/search/i.test(element.label ?? "");
const start = named("Start dictation");
const insert = named("Insert transcript");

function run(command, words) {
  const ran = spawnSync(command, words, { encoding: "utf8" });
  if (ran.status !== 0) throw new Error(`${command} failed: ${ran.stderr.trim()}`);
}

async function record(out) {
  const wave = join(out, "spoken.wav");
  run("/usr/bin/say", ["-v", "Samantha", "-o", wave, "--file-format=WAVE", "--data-format=LEI16@16000", SENTENCE]);
  const bytes = await readFile(wave);
  const data = bytes.indexOf("data", 12, "latin1");
  if (data < 0) throw new Error("The recorded sentence has no sound");
  const size = bytes.readUInt32LE(data + 4);
  const samples = join(out, "spoken.pcm");
  await writeFile(samples, bytes.subarray(data + 8, data + 8 + size));
  return { samples, seconds: size / 32_000 };
}

async function empty(app) {
  await app.click(await app.find(field, { what: "The composer" }));
  await app.key("a", ["cmd"]);
  await app.key("Backspace");
  await app.find((element) => field(element) && !element.value, { what: "The empty composer" });
}

async function confirm(app, out, picture) {
  const until = Date.now() + MODEL_TIMEOUT;
  while ((await app.elements()).some((element) => says(element, "Downloading speech model"))) {
    if (Date.now() > until) throw new Error("The speech model did not arrive within 10 minutes");
    await pause(1000);
  }
  await app.find((element) => says(element, "Listening"), { what: "The recording" });
  await app.picture(join(out, `${picture}-recording.jpg`));
  await app.click(await app.find(insert, { what: "Insert transcript" }));
  const written = await app.find((element) => field(element) && element.value?.trim(), { timeout: 120_000, what: "The dictated text in the composer" });
  await app.picture(join(out, `${picture}-inserted.jpg`));
  if (!HEARD.test(written.value)) throw new Error(`The composer got "${written.value}", not "${SENTENCE}"`);
  await empty(app);
}

export async function dictate(app, out) {
  const { samples, seconds } = await record(out);
  try {
    await app.ask({ do: "microphone", refuse: true });
    await app.click(await app.find(start, { what: "Start dictation" }));
    await app.find((element) => says(element, "Permission denied by system"), { what: "The message about the denied microphone" });
    await app.picture(join(out, "dictation-denied.jpg"));
    await app.ask({ do: "microphone", samples });
    await app.click(await app.find(start, { what: "Start dictation after the refusal" }));
    await pause((seconds + 1) * 1000);
    await confirm(app, out, "dictation");
  } finally {
    await app.ask({ do: "microphone" });
    const left = (await app.elements()).find(named("Discard dictation"));
    if (left) await app.click(left);
  }
}

export async function dictateAloud(app, out) {
  await record(out);
  await app.click(await app.find(start, { what: "Start dictation" }));
  console.log("Waiting up to 5 minutes for a person to allow the microphone");
  await app.find((element) => /^\d+:\d\d$/.test(element.value ?? "") && element.value !== "0:00", { timeout: 300_000, what: "A recording that runs" });
  run("/usr/bin/afplay", [join(out, "spoken.wav")]);
  await pause(1000);
  await confirm(app, out, "microphone");
}

export async function borrowModels(profile, store) {
  if (!store || !existsSync(store)) return;
  await rm(join(profile, "speech-models"), { recursive: true, force: true });
  run("/bin/cp", ["-cR", resolve(store), join(resolve(profile), "speech-models")]);
}

export async function keepModels(profile, store) {
  const models = join(profile, "speech-models");
  if (!store || !existsSync(models)) return;
  const next = `${resolve(store)}.new`;
  await rm(next, { recursive: true, force: true });
  await mkdir(dirname(next), { recursive: true });
  await cp(models, next, { recursive: true, filter: (source) => !basename(source).startsWith(".staging-") });
  await rm(resolve(store), { recursive: true, force: true });
  await rename(next, resolve(store));
}
