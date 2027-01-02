"""Schneidet die Aufnahmen des Erzählers in einzelne Sätze. Anleitung: docs/erzaehler.md

Aufruf: python3 tools/narrator/cut.py <saetze.json> <aufnahme.wav>, Sätze als [[name, text], ...].
Braucht ffmpeg, espeak-ng und die Pakete librosa und soundfile.

Die Pausen allein verraten nicht, wo ein Kommentar endet: Die Stimme macht sie überall gleich lang. Darum liest
espeak-ng denselben Text, beide Aufnahmen werden übereinandergelegt, und jede Grenze rückt in die nächste Pause.
"""
import json
import subprocess
import sys
import tempfile
from pathlib import Path

import librosa
import numpy as np

RATE = 16000
HOP = 160
# Abstand vor und nach dem Satz (s)
BEFORE, AFTER = 0.06, 0.18
ROOT = Path(__file__).resolve().parents[2] / 'src/narrator'


def features(data):
    mel = librosa.feature.mfcc(y=data, sr=RATE, n_mfcc=20, hop_length=HOP, n_fft=512)[1:]
    mel = np.vstack([mel, librosa.feature.delta(mel)])
    return (mel - mel.mean(1, keepdims=True)) / (mel.std(1, keepdims=True) + 1e-6)


def synthesize(text):
    with tempfile.NamedTemporaryFile(suffix='.wav') as file:
        subprocess.run(['espeak-ng', '-v', 'de', '-p', '20', '-s', '140', '-w', file.name, text], check=True)
        return librosa.effects.trim(librosa.load(file.name, sr=RATE)[0], top_db=45)[0]


def pauses(data):
    level = librosa.feature.rms(y=data, frame_length=320, hop_length=HOP)[0]
    quiet = 20 * np.log10(level / level.max() + 1e-9) < -38
    edges = np.flatnonzero(np.diff(np.concatenate([[0], quiet.astype(int), [0]])))
    return [(a * HOP / RATE, b * HOP / RATE) for a, b in zip(edges[::2], edges[1::2]) if b - a >= 12]


def split(data, texts):
    """Anfang und Ende jedes Textes in Sekunden und wie weit die Grenze dafür rücken musste"""
    gap = np.zeros(int(0.7 * RATE))
    parts, marks, at = [], [], 0
    for text in texts:
        voice = synthesize(text)
        parts += [voice, gap]
        at += len(voice) + len(gap)
        marks.append((at - len(gap) / 2) / HOP)
    _, path = librosa.sequence.dtw(features(np.concatenate(parts)), features(data), metric='cosine')
    path = path[::-1]
    still = pauses(data)
    end = len(data) / RATE
    start = next((b for a, b in still if a < 0.05), 0)
    stop = next((a for a, b in still if b > end - 0.05), end)
    inner = [(a, b) for a, b in still if a > start and b < end - 0.05]
    spoken, moved = [], []
    for mark in marks[:-1]:
        guess = float(np.median(path[np.abs(path[:, 0] - mark) <= 2, 1])) * HOP / RATE
        # Die längere Pause gewinnt, wenn zwei ähnlich nah liegen.
        a, b = min((p for p in inner if p[0] > start + 0.1), key=lambda p: max(p[0] - guess, guess - p[1], 0) - 0.5 * min(p[1] - p[0], 1))
        spoken.append((start, a))
        moved.append(max(a - guess, guess - b, 0))
        start = b
    return [*spoken, (start, stop)], [*moved, 0]


def main(lines, audio):
    data = librosa.load(audio, sr=RATE)[0]
    found, moved = split(data, [text for _, text in lines])
    (ROOT / 'clips').mkdir(exist_ok=True)
    index = ROOT / 'clips.json'
    clips = {clip['file']: clip for clip in json.loads(index.read_text())} if index.exists() else {}
    for (name, text), (a, b), far in zip(lines, found, moved):
        a = max(0, a - BEFORE)
        seconds = b + AFTER - a
        file = f'{name}.mp3'
        subprocess.run([
            'ffmpeg', '-v', 'error', '-y', '-ss', str(a), '-t', str(seconds), '-i', audio, '-af',
            f'highpass=f=60,loudnorm=I=-19:TP=-2:LRA=7,afade=t=in:d=0.02,afade=t=out:st={seconds - 0.12:.3f}:d=0.12',
            '-ac', '1', '-ar', '44100', '-b:a', '64k', '-map_metadata', '-1', str(ROOT / 'clips' / file)], check=True)
        clips[file] = {'text': text, 'file': file, 'seconds': round(seconds, 2)}
        odd = ' <- prüfen' if far > 0.3 or not 6 < len(text) / seconds < 19 else ''
        print(f'{file:22} {seconds:5.1f} s {len(text) / seconds:5.1f} Zeichen/s, {far:.2f} s gerückt{odd}')
    rows = ',\n'.join('  ' + json.dumps(clip, ensure_ascii=False) for clip in clips.values())
    index.write_text(f'[\n{rows}\n]\n')


if __name__ == '__main__':
    main(json.loads(Path(sys.argv[1]).read_text()), sys.argv[2])
