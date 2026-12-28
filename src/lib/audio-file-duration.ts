/** Length of a WAV or FLAC in seconds, read from the file's own header; null when the header does not tell. */
export async function readAudioDurationSec(file: Blob): Promise<number | null> {
  const read = async (start: number, length: number) => new DataView(await file.slice(start, start + length).arrayBuffer());
  const text = (view: DataView, at: number) => (view.byteLength >= at + 4 ? String.fromCharCode(...[0, 1, 2, 3].map((i) => view.getUint8(at + i))) : "");
  const seconds = (value: number) => (Number.isFinite(value) && value > 0 ? Math.round(value * 1000) / 1000 : null);

  const head = await read(0, 42);
  const magic = text(head, 0);

  if (magic === "fLaC") {
    // STREAMINFO is always the first block: 20 bits of sample rate, 3 of channels, 5 of depth, 36 of total samples.
    if (head.byteLength < 26) return null;
    const packed = head.getUint32(18);
    const total = (packed & 0xf) * 2 ** 32 + head.getUint32(22);
    return seconds(total / (packed >>> 12));
  }

  if ((magic !== "RIFF" && magic !== "RF64") || text(head, 8) !== "WAVE") return null;
  let bytesPerSecond = 0;
  let at = 12;
  // Editors put their own blocks before the sound; a broken file must not keep us here forever.
  for (let i = 0; i < 200 && at + 8 <= file.size; i += 1) {
    const chunk = await read(at, 20);
    if (chunk.byteLength < 8) return null;
    const size = chunk.getUint32(4, true);
    const name = text(chunk, 0);
    if (name === "fmt " && chunk.byteLength >= 20) bytesPerSecond = chunk.getUint32(16, true);
    // Files written as a stream (and RF64) do not know their size: then it is everything up to the end.
    if (name === "data") return bytesPerSecond ? seconds((size > 0 ? Math.min(size, file.size - at - 8) : file.size - at - 8) / bytesPerSecond) : null;
    at += 8 + size + (size % 2);
  }
  return null;
}
