import assert from 'node:assert/strict';
import { once } from 'node:events';
import { resolve } from 'node:path';
const root = resolve(process.argv[2], 'lib/dictation');
const audio = await import(`${root}/audio.js`);
const { BufferedTranscriptionSession } = await import(`${root}/buffered-session.js`);
const pcm = Buffer.from([255, 0, 0, 0, 128, 255, 127, 0, 0]).subarray(1);
assert.equal(audio.parsePcmRateFromFormat('audio; RATE = 8000'), 8000);
assert.equal(audio.parsePcmRateFromFormat('bitrate=123', 48), 48);
assert.throws(() => audio.pcm16lePeakAbs(pcm.subarray(1)), /even, got 7/);
assert.equal(audio.pcm16lePeakAbs(pcm), 32768);
assert.deepEqual(audio.pcm16leFrameRms(pcm, 2), [Math.sqrt(32768**2/2), Math.sqrt(32767**2/2)]);
assert.deepEqual([...audio.pcm16leToFloat32(pcm, 2)], [0,-1,1,0]);
const chunks = [];
audio.appendPcmChunk(chunks, pcm);
const exact = Buffer.alloc(20);
audio.appendPcmChunk(chunks, exact);
assert.equal(chunks[1], exact);
const rs = new audio.Pcm16MonoResampler({inputRate: 16000, outputRate: 32000});
const output = Buffer.concat([rs.processChunk(pcm.subarray(0,2)), rs.processChunk(pcm.subarray(2))]);
assert.deepEqual([...audio.toInt16Samples(output)], [0,-16383,-32767,0,32766,16383]);
class Session extends BufferedTranscriptionSession {
  async connect() { this.connected = true; }
  async transcribe(wav) { this.wav = wav; return ' hello '; }
}
const session = new Session();
assert.throws(() => session.commit(), /not connected/);
await session.connect();
const first = session.segmentId;
const committed = [];
session.on('committed', function (payload) { assert.equal(this,session); committed.push(payload); });
const reply = once(session,'transcript');
session.appendPcm16(pcm);
session.commit();
const second = session.segmentId;
assert.equal(session.wav.readUInt32LE(24),16000);
assert.deepEqual(session.wav.subarray(44),pcm);
assert.deepEqual(await reply,[{segmentId:first, transcript:'hello', isFinal:true}]);
const error = new Error('test');
session.transcribe = async () => { throw error; };
const failed = once(session,'error');
session.commit();
assert.equal((await failed)[0],error);
assert.deepEqual(committed,[{segmentId:first,previousSegmentId:null},{segmentId:second,previousSegmentId:first}]);
session.close();
console.log(output.toString('hex'), audio.pcm16ToWav(chunks, 44100).toString('hex'));
