export const multilingualProgram = String.raw`
import sys, os, json, base64, textwrap
output = sys.stdout
sys.stdout = sys.stderr
sys.path[:0] = ["runtime", "."]
os.environ.update(HF_HUB_OFFLINE="1", TOKENIZERS_PARALLELISM="false", HF_HOME=os.path.abspath("cache"))
import numpy as np
engine, threads = sys.argv[1], int(sys.argv[2])

if engine == "supertonic":
    from supertonic import TTS
    model = TTS(model_dir=os.getcwd(), auto_download=False,
                intra_op_num_threads=threads, inter_op_num_threads=1)
    def generate(text, voice, language):
        style = model.get_voice_style(voice)
        return model.synthesize(text, voice_style=style, total_steps=8, lang=language)[0].reshape(-1)
elif engine == "qwenMlx":
    import mlx.core as mx
    from mlx_audio.tts.utils import load_model
    mx.set_cache_limit(160 * 1024 * 1024)
    model = load_model(os.getcwd())
    def generate(text, voice, language):
        return np.concatenate([np.asarray(r.audio).reshape(-1) for r in model.generate(
            text=text, voice=voice.lower(), lang_code=language, max_tokens=640, verbose=False,
            stream=True, streaming_interval=0.48)])
else:
    import onnxruntime as ort
    from tokenizers import Tokenizer, models, pre_tokenizers
    from inference import Pipeline
    tokenizer = Tokenizer(models.BPE.from_file("vocab.json", "merges.txt"))
    tokenizer.pre_tokenizer = pre_tokenizers.ByteLevel(add_prefix_space=False)
    tokenizer.add_special_tokens(["<|endoftext|>", "<|im_start|>", "<|im_end|>"])
    class CustomVoice(Pipeline):
        def _ids(self, text):
            return np.asarray([tokenizer.encode(text).ids], dtype=np.int64)
    class CpuOptions(ort.SessionOptions):
        def __init__(self):
            super().__init__()
            self.intra_op_num_threads = threads
            self.add_session_config_entry("session.intra_op.allow_spinning", "0")
    ort.SessionOptions = CpuOptions
    model = CustomVoice("cpu_int4", ".")
    def generate(text, voice, language):
        codes = model.generate(text, speaker=voice, language=language, max_new_tokens=640, verbose=False)
        return model.decode_chunked(codes[None]).reshape(-1)

for line in sys.stdin.buffer:
    try:
        text, voice, language = json.loads(line)
        parts = [generate(part, voice, language) for part in textwrap.wrap(text, width=180)]
        pcm = (np.clip(np.concatenate(parts), -1, 1)*32767).astype("<i2")
        print(base64.b64encode(pcm).decode("ascii"), file=output, flush=True)
    except Exception:
        print("", file=output, flush=True)
`;
