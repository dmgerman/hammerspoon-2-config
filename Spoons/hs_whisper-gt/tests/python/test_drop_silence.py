"""A recording that drops silence: chunks with offsets, two recordings and a sidecar.

The blocks are half a second long, as the microphone delivers them, and a stand-in VAD
calls a block speech when it is loud.
"""

import json
import wave

import numpy as np
import pytest

BLOCK = 8000  # half a second at 16 kHz


class LevelVad:
    """Speech wherever the window is louder than silence."""

    def __call__(self, tensor, sample_rate):
        loud = float(tensor.abs().max()) > 0.05

        class Result:
            def item(self):
                return 0.9 if loud else 0.0

        return Result()


def speech(blocks):
    return [np.full(BLOCK, 0.3, dtype=np.float32) for _ in range(blocks)]


def silence(blocks):
    return [np.zeros(BLOCK, dtype=np.float32) + 0.001 for _ in range(blocks)]


@pytest.fixture
def record(make_recorder):
    """Record BLOCKS with drop_silence on, and return the recorder once it has stopped."""

    def run(blocks, **settings):
        recorder = make_recorder(vad_model=LevelVad())
        recorder._apply_settings({"drop_silence": True, "speech_margin": 1.0, **settings})
        with recorder.lock:
            recorder._reset_recording_state()
            recorder._speech_files_open()
            recorder.recording = True
        for block in blocks:
            recorder.audio_callback(block.reshape(-1, 1), len(block), None, None)
        recorder.stop_recording()
        return recorder

    return run


def frames(path):
    with wave.open(str(path), "rb") as audio:
        return audio.getnframes()


def test_each_stretch_of_speech_is_a_chunk_with_its_offset(record, transport):
    # 3 s of silence, 2 s of speech, 5 s of silence, 1 s of speech, 0.5 s of silence.
    record(silence(6) + speech(4) + silence(10) + speech(2) + silence(1))

    chunks = transport.of_type("chunk_ready")
    assert [c["chunk_num"] for c in chunks] == [1, 2]
    # The first starts a second before its speech, and keeps a second after it.
    assert chunks[0]["offset"] == 2.0
    assert chunks[0]["duration"] == 4.0
    assert chunks[0]["is_final"] is False
    # The second keeps the half second of silence the recording ended with.
    assert chunks[1]["offset"] == 9.0
    assert chunks[1]["duration"] == 2.5
    assert chunks[1]["is_final"] is True
    assert all(c["speech"] is True for c in chunks)
    assert frames(chunks[0]["audio_file"]) == 4 * 16000


def test_the_files_and_the_sidecar(record, transport):
    record(silence(6) + speech(4) + silence(10) + speech(2) + silence(1))

    assert transport.types()[-3:] == ["complete_file", "chunk_ready", "recording_stopped"]
    complete = transport.of_type("complete_file")[0]
    assert frames(complete["file_path"]) == 23 * BLOCK
    assert frames(complete["speech_file"]) == int(6.5 * 16000)

    sidecar = json.loads(open(complete["sidecar_file"]).read())
    assert sidecar["duration"] == 11.5
    assert sidecar["speech_margin"] == 1.0
    assert sidecar["segments"] == [
        {"chunk": 1, "recording_start": 2.0, "recording_end": 6.0,
         "speech_start": 0.0, "speech_end": 4.0},
        {"chunk": 2, "recording_start": 9.0, "recording_end": 11.5,
         "speech_start": 4.0, "speech_end": 6.5},
    ]


def test_a_short_pause_stays_inside_the_chunk(record, transport):
    record(speech(2) + silence(2) + speech(2), silence_threshold=2.0)

    chunks = transport.of_type("chunk_ready")
    assert len(chunks) == 1
    assert chunks[0]["offset"] == 0.0
    assert chunks[0]["duration"] == 3.0


def test_silence_alone_produces_no_chunk(record, transport):
    record(silence(20))

    assert "chunk_ready" not in transport.types()
    complete = transport.of_type("complete_file")[0]
    assert frames(complete["file_path"]) == 20 * BLOCK
    assert frames(complete["speech_file"]) == 0
    assert json.loads(open(complete["sidecar_file"]).read())["segments"] == []


def test_a_long_stretch_is_cut_at_the_maximum(record, transport):
    record(speech(5), max_chunk_duration=1.0)

    chunks = transport.of_type("chunk_ready")
    assert [(c["offset"], c["duration"]) for c in chunks] == [(0.0, 1.0), (1.0, 1.0), (2.0, 0.5)]
    assert [c["is_final"] for c in chunks] == [False, False, True]


def test_nothing_is_kept_in_memory(record):
    recorder = record(silence(6) + speech(4) + silence(10))
    assert recorder.all_audio == []
    assert recorder.speech_blocks == []


def test_without_it_the_chunks_carry_no_offset(make_recorder, transport):
    recorder = make_recorder()
    recorder._emit_chunk_ready("/path/chunk.wav")
    assert "offset" not in transport.events[-1]
