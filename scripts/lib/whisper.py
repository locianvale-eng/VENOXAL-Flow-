#!/usr/bin/env python3
"""faster-whisper word timestamps -> JSON [{word,start,end}].  usage: whisper.py audio.wav out.json [lang] [model]"""
import sys, json
from faster_whisper import WhisperModel
from faster_whisper.audio import decode_audio
audio, out = sys.argv[1], sys.argv[2]
lang = sys.argv[3] if len(sys.argv) > 3 and sys.argv[3] != 'auto' else None
pcm = decode_audio(audio)  # first: a broken decoder must not look like a model problem
model = WhisperModel(sys.argv[4] if len(sys.argv) > 4 else 'small', device='cpu', compute_type='int8')
segs, _ = model.transcribe(pcm, word_timestamps=True, language=lang, vad_filter=True)
words = [{'word': w.word.strip(), 'start': round(w.start, 3), 'end': round(w.end, 3)} for s in segs for w in (s.words or [])]
json.dump(words, open(out, 'w'), ensure_ascii=False)
print(len(words), 'words')
