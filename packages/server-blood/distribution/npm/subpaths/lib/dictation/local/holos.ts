import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline';
import { modelInterpreter } from '../../../model-interpreter.js';
import { resolveEngineThreads } from './engine-threads.js';
import { multilingualProgram } from './multilingual-tts.js';
import { speechWav } from './speech-controls.js';
import type * as API from '../../../../contracts/lib/dictation/local/holos.js';

interface Job { resolve: (audio: Buffer) => void; reject: (error: Error) => void; timer: NodeJS.Timeout }

const program = String.raw`
import sys, base64, json, re, textwrap
sys.path[:0] = ["runtime", "."]
import marisa_trie, numpy as np
from ipa_uk import ipa
if sys.argv[1] == "mlx":
    from holos_mlx import HolosTTS
    model = HolosTTS(".")
else:
    import onnxruntime as ort
    from holos_onnx import HolosTTS
    options = ort.SessionOptions()
    options.intra_op_num_threads = int(sys.argv[2])
    options.add_session_config_entry("session.intra_op.allow_spinning", "0")
    model = HolosTTS(".", providers=["CPUExecutionProvider"], session_options=options)
dictionary = marisa_trie.BytesTrie().load("stress.trie")
names = model.list_voices()
digits = "нуль один два три чотири п’ять шість сім вісім дев’ять".split()
def accent(match):
    word = match[0]
    if "\u0301" in word:
        return word
    for form in (word, word.lower(), word.title()):
        if form in dictionary:
            for record in dictionary[form][0].split(b"\xff"):
                positions = record.partition(b"\xfe")[0]
                if positions:
                    i = positions[0]
                    return word[:i] + "\u0301" + word[i:]
    return word

def speak(text, speaker):
    text = re.sub("[0-9]", lambda m: " "+digits[int(m[0])]+" ", text)
    text = re.sub("[^а-яА-ЯіІїЇєЄґҐьЬ’'\u0301.,!?;: -]", " ", text)
    audio = []
    for part in textwrap.wrap(text, width=180):
        if not re.search("[а-яієїґ]", part, re.I):
            continue
        phones = ipa(re.sub(r"[а-яієїґ’'\u0301]+", accent, part, flags=re.I))
        samples = model.generate(phones, voice=names[speaker])
        audio.append((np.clip(samples, -1, 1)*32767).astype("<i2").tobytes())
    return b"".join(audio)

for line in sys.stdin.buffer:
    try:
        print(base64.b64encode(speak(*json.loads(line))).decode("ascii"), flush=True)
    except Exception:
        print("", flush=True)
`;

export const createSpeechEngine: typeof API.createSpeechEngine = (dir, python, backend) => {
  const script = backend === 'mlx' || backend === 'onnx' ? program : multilingualProgram;
  const child = spawn(modelInterpreter(dir, python), ['-I', '-S', '-B', '-c', script, backend, String(resolveEngineThreads())], {
    cwd: dir, windowsHide: true, stdio: ['pipe', 'pipe', 'ignore'],
  });
  const lines = createInterface({ input: child.stdout });
  const jobs: Job[] = [];
  let closed = false;
  let idle: NodeJS.Timeout | undefined;
  function close() {
    if (closed) return;
    closed = true;
    clearTimeout(idle);
    child.kill();
    lines.close();
    for (const job of jobs.splice(0)) {
      clearTimeout(job.timer);
      job.reject(new Error('Speech engine stopped before returning audio'));
    }
  }
  child.once('error', close);
  child.once('exit', close);
  child.stdin.on('error', close);
  lines.on('line', line => {
    const job = jobs.shift();
    if (!job) return;
    clearTimeout(job.timer);
    const pcm = Buffer.from(line, 'base64');
    if (pcm.length) job.resolve(pcm);
    else job.reject(new Error('Speech engine could not synthesize this text'));
    if (!jobs.length) idle = setTimeout(close, 300000);
  });
  function request(input: Array<string | number>) {
    return new Promise<Buffer>((resolve, reject) => {
      clearTimeout(idle);
      jobs.push({ resolve, reject, timer: setTimeout(close, 120000) });
      child.stdin.write(JSON.stringify(input) + '\n');
    });
  }
  return {
    close,
    get closed() { return closed; },
    async synthesize(text, speaker = 0, speed = 1, pitch = 1, multilingual) {
      if (text.length > 4000) throw new Error('Speech engine accepts up to 4000 characters per request');
      if (closed || jobs.length >= 8) throw new Error('Speech engine is unavailable or busy');
      const pcm = await request(multilingual ? [text, multilingual.voice, multilingual.language]
        : [text, Number.isInteger(speaker) && speaker >= 0 && speaker < 3 ? speaker : 0]);
      return speechWav(pcm, backend === 'supertonic' ? 44100 : 24000, speed, pitch);
    },
  };
};
