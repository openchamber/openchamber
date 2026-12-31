import { StringDecoder } from 'node:string_decoder';

export const EXEC_JOB_MAX_OUTPUT_BYTES = 1 << 20;

interface Output {
  stdout: string;
  stderr: string;
  capturedBytes: number;
  outputTruncated?: true;
}

export function createExecOutput(maxBytes: number) {
  const result: Output = { stdout: '', stderr: '', capturedBytes: 0 };
  let closed = false;
  function pipe(name: 'stdout' | 'stderr') {
    const utf8 = new StringDecoder();
    let clipped = false;
    function append(bytes: Buffer) {
      if (closed) return;
      const available = maxBytes - result.capturedBytes;
      if (bytes.length > available) clipped = true;
      if (!available) return;
      const chunk = bytes.subarray(0, available);
      result[name] += utf8.write(chunk);
      result.capturedBytes += chunk.length;
    }
    function close() {
      if (clipped) result.outputTruncated = true;
      else result[name] += utf8.end();
      result[name] = result[name].trim();
    }
    return { append, close };
  }
  const out = pipe('stdout');
  const err = pipe('stderr');
  return {
    stdout: out.append,
    stderr: err.append,
    finish() {
      if (!closed) {
        out.close();
        err.close();
        closed = true;
      }
      return result;
    },
  };
}
