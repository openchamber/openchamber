export const trackedStreamBody = (body, controller, finish) => {
  const reader = body.getReader();
  return new ReadableStream({
    async pull(stream) {
      try {
        const { done, value } = await reader.read();
        if (done) {
          finish();
          stream.close();
          return;
        }
        stream.enqueue(value);
      } catch (error) {
        finish();
        stream.error(error);
      }
    },
    async cancel(reason) {
      finish();
      try {
        controller.abort();
      } catch {
      }
      await reader.cancel(reason).catch(() => {});
    },
  });
};
