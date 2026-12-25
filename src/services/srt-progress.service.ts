export type SrtCue = { key: string; number: string; text: string };
export type SrtWriteAnalysis = {
  structuralChange: boolean;
  changed: SrtCue[];
};

const timingLine = /^\s*(\d{2}:\d{2}:\d{2}[,.]\d{3})\s*-->\s*(\d{2}:\d{2}:\d{2}[,.]\d{3})(?:\s+.*)?$/;

function cuesFrom(text: string): SrtCue[] | undefined {
  const normalized = text.replace(/^\uFEFF/, '').replace(/\r\n/g, '\n').trim();
  if (!normalized) return [];
  const blocks = normalized.split(/\n[\t ]*\n+/);
  const occurrences = new Map<string, number>();
  const cues: SrtCue[] = [];

  for (let index = 0; index < blocks.length; index++) {
    const lines = blocks[index].split('\n');
    const timingIndex = lines.findIndex(line => timingLine.test(line));
    if (timingIndex < 0) return;

    const timing = lines[timingIndex].match(timingLine);
    if (!timing) return;
    const preceding = lines[timingIndex - 1]?.trim().replace(/^\uFEFF/, '');
    const number = preceding && /^\d+$/.test(preceding) ? preceding : String(index + 1);
    const baseKey = number + '\u0000' + timing[1] + '-->' + timing[2];
    const occurrence = (occurrences.get(baseKey) || 0) + 1;
    occurrences.set(baseKey, occurrence);
    cues.push({
      key: baseKey + '\u0000' + occurrence,
      number,
      text: lines.slice(timingIndex + 1).join('\n').replace(/\s+$/, ''),
    });
  }

  return cues.length ? cues : undefined;
}

export function analyzeSrtWrite(before: string | undefined, after: string): SrtWriteAnalysis | undefined {
  const next = cuesFrom(after);
  if (!next) return;

  const previous = before === undefined ? [] : cuesFrom(before);
  if (!previous) return;

  const previousKeys = previous.map(cue => cue.key);
  const nextKeys = next.map(cue => cue.key);
  const previousKeySet = new Set(previousKeys);
  const retainedKeys = nextKeys.filter(key => previousKeySet.has(key));
  const structuralChange = retainedKeys.length !== previousKeys.length ||
    retainedKeys.some((key, index) => key !== previousKeys[index]);
  const previousByKey = new Map(previous.map(cue => [cue.key, cue]));
  const changed = next.filter(cue => previousByKey.get(cue.key)?.text !== cue.text);

  return { structuralChange, changed };
}

export function explicitSrtCorrectionCueNumbers(messages: string[]): Set<string> {
  const output = new Set<string>();
  const correction = /(?:sửa|chỉnh|hiệu\s*đính|dịch(?:\s*lại)?|correct|fix|revise|retranslate)/i;
  const cueReference = /(?:cue|câu|phụ\s*đề|subtitle)\s*(?:số\s*)?#?\s*(\d+)/gi;
  for (const message of messages) {
    if (!correction.test(message)) continue;
    for (const match of message.matchAll(cueReference)) output.add(match[1]);
  }
  return output;
}
