"""Deterministic unit tests for the Speech DSP v2.2 scoring rules (hermetic: no model files needed)."""

from __future__ import annotations

import io
import math
import sys
import unicodedata
import unittest
import wave
from pathlib import Path
from unittest.mock import patch

import numpy as np

SPEECH_DIR = Path(__file__).resolve().parent
if str(SPEECH_DIR) not in sys.path:
    sys.path.insert(0, str(SPEECH_DIR))

from pron.f0_contour import SyllableToneCues, resample_f0_track, track_utterance_f0, wav2vec2_num_frames
from pron.g2p_north import PHONEME_TO_ID, PHONEME_VOCAB, g2p_phrase, g2p_syllable, get_confusion_competitors
from pron.scorer import (
    AlignedTokenSpan,
    PronunciationScorer,
    PronunciationThresholds,
    _apply_northern_tone_cues_fusion,
    _compute_sibilant_sber_llr,
    ctc_forward_log_likelihood,
    ctc_forward_log_likelihood_batch,
    get_dsp_v22_flags,
    set_dsp_v22_flags,
    trim_silence_16k,
)

RATE = 16000
HOP = 320


def _log_softmax(x: np.ndarray) -> np.ndarray:
    x = np.asarray(x, dtype=np.float64)
    m = float(np.max(x))
    return (x - (m + math.log(float(np.sum(np.exp(x - m)))))).astype(np.float32)


def _cues(**kw) -> SyllableToneCues:
    base = dict(
        late_rise_st=0.0,
        mid_creak_jitter=0.0,
        final_glottal_cutoff=0.0,
        end_minus_start_st=0.0,
        voiced_frames=10,
        first_half_slope_st=0.0,
        second_half_rise_st=0.0,
    )
    base.update(kw)
    return SyllableToneCues(**base)


def _bandpass_noise(n: int, lo_hz: float, hi_hz: float, seed: int, amp: float = 0.05) -> np.ndarray:
    rng = np.random.default_rng(seed)
    white = rng.standard_normal(n)
    spec = np.fft.rfft(white)
    freqs = np.fft.rfftfreq(n, 1.0 / RATE)
    spec[(freqs < lo_hz) | (freqs > hi_hz)] = 0.0
    y = np.fft.irfft(spec, n=n)
    return (amp * y / (np.std(y) + 1e-12)).astype(np.float64)


def _voiced_vowel(n: int, f0: float, formants: tuple[float, ...], amp: float = 0.22) -> np.ndarray:
    t = np.arange(n, dtype=np.float64) / RATE
    out = np.zeros(n, dtype=np.float64)
    h = 1
    while h * f0 < 7500.0:
        fh = h * f0
        gain = sum(1.0 / (1.0 + ((fh - fm) / 110.0) ** 2) for fm in formants) / (1.0 + 0.0004 * fh)
        out += gain * np.sin(2.0 * np.pi * fh * t)
        h += 1
    return amp * out / (np.max(np.abs(out)) + 1e-12)


def _make_wav_bytes(samples: np.ndarray) -> bytes:
    pcm = np.clip(np.round(np.asarray(samples, dtype=np.float64) * 32767.0), -32767, 32767).astype("<i2")
    buf = io.BytesIO()
    with wave.open(buf, "wb") as wf:
        wf.setnchannels(1)
        wf.setsampwidth(2)
        wf.setframerate(RATE)
        wf.writeframes(pcm.tobytes())
    return buf.getvalue()


def _scorer_from_timeline(timeline: list[tuple[str, int, int]], T: int, extra: list[tuple[str, int, int, float]] | None = None, tones: list[tuple[int, int, int]] | None = None) -> PronunciationScorer:
    """Hermetic scorer whose CTC posteriors follow an explicit ``(token, start, end)`` frame timeline."""
    V = len(PHONEME_VOCAB)

    def fake_acoustic(waveform: np.ndarray):
        logits = np.full((T, V), -7.5, dtype=np.float32)
        logits[:, 0] = -2.2
        for tok, s, e in timeline:
            logits[s:e, PHONEME_TO_ID[tok]] = 3.6
        for tok, s, e, val in extra or []:
            logits[s:e, PHONEME_TO_ID[tok]] = val
        mx = np.max(logits, axis=-1, keepdims=True)
        sh = logits - mx
        lp = sh - np.log(np.sum(np.exp(sh), axis=-1, keepdims=True))
        hid = np.zeros((T, 256), dtype=np.float32)
        for tone, s, e in tones or []:
            hid[s:e, tone - 1] = 1.0
        return lp.astype(np.float32), hid

    def fake_tone(pooled: np.ndarray, _f0: np.ndarray) -> np.ndarray:
        S = int(pooled.shape[0])
        lg = np.full((S, 6), -4.0, dtype=np.float32)
        for i in range(S):
            lg[i, int(np.argmax(pooled[i, :6]))] = 3.5
        return np.stack([_log_softmax(r) for r in lg], axis=0)

    return PronunciationScorer(fake_acoustic, fake_tone, thresholds=PronunciationThresholds(calibrated=True), model_id="hermetic-v22")


class DspV22RuleTests(unittest.TestCase):
    def setUp(self) -> None:
        set_dsp_v22_flags(enable_all=True)

    def tearDown(self) -> None:
        set_dsp_v22_flags(reset=True)

    # 1 ------------------------------------------------------------------------------------------
    def test_checked_coda_phonotactic_mask_only_sac_nang_log_softmax(self):
        raw = _log_softmax(np.array([1.0, 0.5, 0.2, 2.0, 1.5, 0.1]))  # h\u1ecfi most likely a priori
        cues = _cues(voiced_frames=8, end_minus_start_st=1.5)
        high = np.array([0.8, 0.5, 0.0, 0.0, 0.0], dtype=np.float32)   # high mean, rising -> s\u1eafc
        low = np.array([-0.8, -0.5, 0.0, 0.0, 0.0], dtype=np.float32)  # low mean, falling -> n\u1eb7ng

        for f0_feat, winner in ((high, 2), (low, 5)):
            out = _apply_northern_tone_cues_fusion(raw, cues, True, f0_feat, is_consonant_coda=True)
            np.testing.assert_array_equal(out[[0, 1, 3, 4]], np.full(4, -30.0, dtype=np.float32))
            lse = math.log(math.exp(float(out[2])) + math.exp(float(out[5])))
            self.assertAlmostEqual(lse, 0.0, places=5)  # proper log-softmax over {s\u1eafc, n\u1eb7ng}
            self.assertEqual(int(np.argmax(out)), winner)

        # Rule A disabled -> v2.0 behaviour: checked syllables are returned untouched
        set_dsp_v22_flags({"tone_rule_a": False})
        out_off = _apply_northern_tone_cues_fusion(raw, cues, True, high, is_consonant_coda=True)
        np.testing.assert_allclose(out_off, raw, atol=1e-6)
        # Open syllables are never masked
        set_dsp_v22_flags(enable_all=True)
        out_open = _apply_northern_tone_cues_fusion(raw, _cues(voiced_frames=3), False, high)
        self.assertTrue(np.all(out_open > -29.0))

    # 2 ------------------------------------------------------------------------------------------
    def _sibilant_llr(self, fric_band: tuple[float, float], vowel_formants: tuple[float, ...], scale: float, expected: str) -> float:
        f0 = 205.0 if scale == 1.0 else 300.0
        lead = np.zeros(int(0.10 * RATE))
        fric = _bandpass_noise(int(0.16 * RATE), fric_band[0] * scale, min(7900.0, fric_band[1] * scale), seed=7)
        vowel = _voiced_vowel(int(0.32 * RATE), f0, tuple(f * scale for f in vowel_formants))
        tail = np.zeros(int(0.08 * RATE))
        sig = np.concatenate([lead, fric, vowel, tail]).astype(np.float32)
        raw_track = track_utterance_f0(sig)
        time_scale = 1.0 / scale  # child-VTLN warped frames map back to raw time by len(raw)/len(warped)
        T_w = int(round(raw_track.f0_hz.size * scale))
        track = resample_f0_track(raw_track, T_w)
        fr = lambda sec: int(round(sec * RATE / (HOP * time_scale)))  # noqa: E731
        ini = AlignedTokenSpan(token=expected, token_id=PHONEME_TO_ID[expected], syllable_index=0, start_frame=fr(0.11), end_frame=fr(0.25))
        llr, active = _compute_sibilant_sber_llr(
            sig, time_scale, ini, fr(0.09), T_w - 1, track, expected, prev_syl_end_frame=0, f_scale=scale
        )
        self.assertTrue(active, "sibilant frication must be detected")
        return llr

    def test_sibilant_llr_excludes_vowel_f2_bleed_and_separates_s_x_under_vtln(self):
        S_BAND = (2300.0, 4500.0)   # retroflex Northern s: low spectral centroid
        X_BAND = (4900.0, 7700.0)   # alveolar x: high spectral centroid
        FRONT_I = (300.0, 2300.0, 3000.0)
        BACK_U = (320.0, 800.0, 2300.0)
        for scale in (1.0, 1.17):
            s_llr = self._sibilant_llr(S_BAND, FRONT_I, scale, "s")
            x_as_s = self._sibilant_llr(X_BAND, FRONT_I, scale, "s")
            x_llr = self._sibilant_llr(X_BAND, FRONT_I, scale, "x")
            self.assertGreater(s_llr, 0.5, f"s heard as s must support expected s (scale={scale})")
            self.assertLess(x_as_s, -0.5, f"x heard for target s must be flagged (scale={scale})")
            self.assertAlmostEqual(x_llr, -x_as_s, places=6)
            # The analysis window ends at voicing onset: following-vowel F2 (/i/ 2300 Hz vs /u/ 800 Hz)
            # must not change the frication evidence at all (v2.0 leaked ~11 ms of vowel into the window).
            s_llr_u = self._sibilant_llr(S_BAND, BACK_U, scale, "s")
            self.assertAlmostEqual(s_llr, s_llr_u, places=9)
            mid_band = (3000.0, 5600.0) if scale == 1.0 else (3800.0, 6400.0)  # unclipped LLR regime
            mid_i = self._sibilant_llr(mid_band, FRONT_I, scale, "x")
            mid_u = self._sibilant_llr(mid_band, BACK_U, scale, "x")
            self.assertLess(abs(mid_i), 3.19)
            self.assertAlmostEqual(mid_i, mid_u, places=9)

    # 3 ------------------------------------------------------------------------------------------
    def test_f0_hann_compensation_prevents_115hz_male_harmonic_jumps(self):
        f0 = 115.0

        def voiced(dur: float, amps: tuple[float, ...], seed: int) -> np.ndarray:
            rng = np.random.default_rng(seed)
            n = int(dur * RATE)
            # ~1.5% smoothed vocal jitter
            inst = f0 * (1.0 + 0.015 * np.convolve(rng.standard_normal(n), np.ones(160) / 160.0, mode="same") * 12.0)
            ph = 2.0 * np.pi * np.cumsum(inst) / RATE
            return sum(a * np.sin((h + 1) * ph) for h, a in enumerate(amps))

        gap = lambda dur, seed: _bandpass_noise(int(dur * RATE), 2500.0, 7000.0, seed=seed, amp=0.02)  # noqa: E731
        # Formant-boosted 3rd (F1 ~345 Hz) or 4th (~460 Hz) harmonic with a weak fundamental: the v2.0
        # raw Hann-ACF tracker locks onto 3x / 4x for every frame of these signals.
        for amps, harmonic in (((0.04, 0.07, 0.30, 0.08, 0.10, 0.05), 3), ((0.04, 0.07, 0.15, 0.30, 0.10, 0.05), 4)):
            sig = np.concatenate(
                [voiced(0.24, amps, 1), gap(0.06, 1), voiced(0.22, amps, 2), gap(0.07, 2), voiced(0.20, amps, 3)]
            ).astype(np.float32)
            track = track_utterance_f0(sig)
            vf = track.f0_hz[track.voiced]
            self.assertGreaterEqual(vf.size, 25)
            bad = vf[(vf < 0.85 * f0) | (vf > 1.18 * f0)]
            self.assertEqual(bad.size, 0, f"{harmonic}x harmonic jumps: {sorted(set(np.round(bad).tolist()))}")
            self.assertAlmostEqual(float(track.ref_f0_hz), f0, delta=6.0)

    # 4 ------------------------------------------------------------------------------------------
    def test_open_rime_mid_trough_recovery_favors_nga_but_nasal_coda_nang_untouched(self):
        raw = _log_softmax(np.array([-2.0, -3.0, -2.5, -1.6, 0.2, 1.0]))  # n\u1eb7ng(6) > ng\u00e3(5) a priori
        cues = _cues(
            voiced_frames=11,
            first_half_slope_st=-1.6,
            second_half_rise_st=1.9,
            late_rise_st=1.3,
            mid_creak_jitter=0.30,
            end_minus_start_st=0.4,
        )
        f0_feat = np.array([0.0, 0.1, 0.55, 0.05, 0.10], dtype=np.float32)  # early trough, U-curvature
        out_open = _apply_northern_tone_cues_fusion(raw, cues, False, f0_feat, is_consonant_coda=False)
        self.assertEqual(int(np.argmax(out_open)), 4, "open rime with mid-trough recovery must become ng\u00e3")
        self.assertLess(float(out_open[5]), float(raw[5]))

        out_nasal = _apply_northern_tone_cues_fusion(raw, cues, False, f0_feat, is_consonant_coda=True)
        self.assertEqual(int(np.argmax(out_nasal)), 5, "nasal-coda n\u1eb7ng must stay n\u1eb7ng")
        np.testing.assert_allclose(out_nasal, raw, atol=1e-5)  # no rule fires: exactly renormalised raw

        # Low-register smooth [212] n\u1eb7ng where ng\u00e3 is uncompetitive must stay n\u1eb7ng (never falsely flip to ng\u00e3)
        raw_smooth_nang = _log_softmax(np.array([-5.2, -4.4, -5.3, -4.8, -4.4, -0.04]))
        cues_smooth_nang = _cues(
            voiced_frames=9,
            first_half_slope_st=-1.6,
            second_half_rise_st=1.4,
            late_rise_st=1.7,
            mid_creak_jitter=0.02,
            end_minus_start_st=-0.5,
        )
        f0_low_nang = np.array([-0.45, -0.07, 0.55, -0.05, 0.00], dtype=np.float32)
        out_smooth = _apply_northern_tone_cues_fusion(raw_smooth_nang, cues_smooth_nang, False, f0_low_nang, is_consonant_coda=False)
        self.assertEqual(int(np.argmax(out_smooth)), 5, "low-register smooth [212] n\u1eb7ng must stay n\u1eb7ng")

    # 5 ------------------------------------------------------------------------------------------
    def test_abrupt_short_low_fall_promotes_nang_over_hoi(self):
        raw = _log_softmax(np.array([-2.0, -1.5, -3.0, 1.0, -1.0, 0.3]))  # h\u1ecfi(4) > n\u1eb7ng(6) a priori
        f0_feat = np.array([-0.6, -0.9, 0.05, 0.10, 0.40], dtype=np.float32)
        abrupt = _cues(voiced_frames=7, late_rise_st=0.05, end_minus_start_st=-3.1, final_glottal_cutoff=0.55)
        out = _apply_northern_tone_cues_fusion(raw, abrupt, False, f0_feat, is_consonant_coda=False)
        self.assertEqual(int(np.argmax(out)), 5)
        self.assertLess(float(out[3]), float(raw[3]))

        # Child-VTLN terminal-minimum branch (no glottal cutoff, terminal F0 minimum, flat tail)
        f0_term = np.array([-0.5, -0.8, 0.10, 0.45, 0.10], dtype=np.float32)
        child = _cues(voiced_frames=9, late_rise_st=0.10, end_minus_start_st=-1.6, final_glottal_cutoff=0.05, second_half_rise_st=0.05)
        raw2 = _log_softmax(np.array([-2.0, -1.5, -3.0, 0.6, -1.0, 0.3]))
        out2 = _apply_northern_tone_cues_fusion(raw2, child, False, f0_term, is_consonant_coda=False)
        self.assertEqual(int(np.argmax(out2)), 5)

        # A genuine dipping-rising h\u1ecfi keeps h\u1ecfi
        hoi = _cues(voiced_frames=12, late_rise_st=2.6, end_minus_start_st=0.3, mid_creak_jitter=0.03, final_glottal_cutoff=0.0)
        out3 = _apply_northern_tone_cues_fusion(raw, hoi, False, np.array([0.0, 0.0, 0.7, 0.0, 0.1], dtype=np.float32))
        self.assertEqual(int(np.argmax(out3)), 3)

    # 6 ------------------------------------------------------------------------------------------
    def test_multi_syllable_onset_and_coda_window_clamping(self):
        # "b\u00e0n n\u00f3n": b a -n | n \u00f4 -n with a lateral 'l' burst in the last 2 frames of syllable 1
        # and a velar '-ng' burst in the first 2 frames of syllable 2 (inside the neighbours' windows).
        T = 48
        timeline = [("b", 1, 6), ("a", 6, 15), ("-n", 15, 22), ("n", 22, 28), ("\u00f4", 28, 38), ("-n", 38, 46)]
        extra = [("l", 20, 22, 3.2), ("-ng", 22, 24, 3.2)]
        tones = [(2, 0, 22), (3, 22, 48)]
        wav = _voiced_vowel(int((T * HOP + 400) / 1.0), 190.0, (700.0, 1200.0, 2600.0))
        res = {}
        for clamp in (True, False):
            set_dsp_v22_flags({"syl_window_clamp": clamp})
            sc = _scorer_from_timeline(timeline, T, extra=extra, tones=tones)
            r = sc.score_samples(wav.astype(np.float32), "b\u00e0n n\u00f3n", "NORTH_STANDARD")
            objs = r["syllableObjects"]
            res[clamp] = (objs[1].initial.margin, objs[0].rime.margin, objs[1].initial.ok, objs[0].rime.ok)
        on, off = res[True], res[False]
        self.assertGreater(on[0], off[0] + 0.25, f"onset window of syllable 2 must exclude syllable-1 'l' burst: {res}")
        self.assertGreater(on[1], off[1] + 0.25, f"coda window of syllable 1 must exclude syllable-2 '-ng' burst: {res}")
        self.assertTrue(on[2] and on[3], f"clamped windows must accept the correct phrase: {res}")

    # 7 ------------------------------------------------------------------------------------------
    def test_g2p_bidirectional_kh_h_ng_g_p_b_competitors_nfc(self):
        def ini_comps(word: str) -> list[tuple[str, str]]:
            syl = g2p_syllable(unicodedata.normalize("NFD", word))  # decomposed input must be handled
            out = []
            for c in get_confusion_competitors(syl, "NORTH_STANDARD"):
                if c.focus_unit == "initial":
                    self.assertTrue(unicodedata.is_normalized("NFC", c.syllable.text), c.syllable.text)
                    self.assertEqual(c.syllable.ctc_tokens[0], c.competitor)
                    out.append((c.competitor, c.syllable.text))
            return out

        self.assertIn(("h", "h\u00f3"), ini_comps("kh\u00f3"))
        self.assertIn(("kh", "khoa"), ini_comps("hoa"))
        self.assertIn(("g", "g\u1ee7"), ini_comps("ng\u1ee7"))
        self.assertIn(("g", "gh\u0129"), ini_comps("ngh\u0129"))     # ngh -> gh before front vowels
        self.assertIn(("g", "gh\u1ec7"), ini_comps("ngh\u1ec7"))
        self.assertIn(("ng", "ng\u00e0"), ini_comps("g\u00e0"))
        self.assertIn(("ng", "ngh\u1ebf"), ini_comps("gh\u1ebf"))   # gh -> ngh before front vowels
        self.assertIn(("b", "bin"), ini_comps("pin"))
        self.assertEqual(ini_comps("bin"), [])  # p->b is one-directional (b has no NORTH_STANDARD competitor)

        set_dsp_v22_flags({"comp_kh_h_ng_g_p_b": False})
        self.assertEqual(ini_comps("kh\u00f3"), [])
        self.assertEqual(ini_comps("pin"), [])

    # 8 ------------------------------------------------------------------------------------------
    def test_batched_ctc_forward_exact_parity_and_quick_pruning_keeps_minimal_pairs(self):
        rng = np.random.default_rng(1234)
        V = len(PHONEME_VOCAB)
        for T in (1, 2, 7, 33):
            lg = rng.standard_normal((T, V)).astype(np.float32) * 2.0
            lp = (lg - np.log(np.sum(np.exp(lg), axis=1, keepdims=True))).astype(np.float32)
            seqs = [[], [5], [5, 5], [3, 24, 39], [9, 9, 31, 40, 40], list(rng.integers(1, V, size=6))]
            batch = ctc_forward_log_likelihood_batch(lp, seqs)
            for s, b in zip(seqs, batch):
                self.assertLess(abs(ctc_forward_log_likelihood(lp, s) - b), 1e-6, (T, s))

        spoken = "n\u00f3n"
        syls = g2p_phrase(spoken)
        toks = [t for s in syls for t in s.ctc_tokens]
        T = 30
        step = T // len(toks)
        timeline = [(tok, i * step + 1, (i + 1) * step) for i, tok in enumerate(toks)]
        sc = _scorer_from_timeline(timeline, T, tones=[(syls[0].tone, 0, T)])
        wav = _make_wav_bytes(_voiced_vowel(int(0.62 * RATE), 200.0, (500.0, 1000.0, 2600.0)))
        cands = ["l\u00f3n", "n\u00f3ng", "n\u1ecdn", "qu\u1ea3 cam", "con c\u00e1", "b\u00e1nh m\u00ec ngon"]

        aligned: list[str] = []
        orig = sc._prepare_candidate_alignment

        def spy(ctc_lp, tone_h, f0_track, syllables):
            aligned.append(" ".join(s.text for s in syllables))
            return orig(ctc_lp, tone_h, f0_track, syllables)

        with patch.object(sc, "_prepare_candidate_alignment", side_effect=spy):
            res_on = sc.score_quick_payload(wav, target_text=spoken, candidates=cands)
        set_dsp_v22_flags({"quick_pruning": False})
        res_off = sc.score_quick_payload(wav, target_text=spoken, candidates=cands)

        for minimal in (spoken, "l\u00f3n", "n\u00f3ng", "n\u1ecdn"):
            self.assertIn(minimal, aligned, f"minimal pair {minimal!r} must survive pruning: {aligned}")
        self.assertNotIn("b\u00e1nh m\u00ec ngon", aligned, "distant WordRain foil should be pruned")
        self.assertEqual(res_on["matchedText"], spoken)
        self.assertEqual(res_on["matchedText"], res_off["matchedText"])
        on_scores = {c["text"]: c for c in res_on["candidateScores"]}
        for c in res_off["candidateScores"]:
            if c["text"] in aligned:
                self.assertEqual(on_scores[c["text"]]["verdict"], c["verdict"])
                self.assertAlmostEqual(on_scores[c["text"]]["acousticScore"], c["acousticScore"], places=6)

    def test_flag_registry_ship_gate_defaults_and_default_trim_pad_130_105(self):
        flags = set_dsp_v22_flags(reset=True)
        self.assertEqual(len(flags), 17)
        self.assertNotIn("trim_pad_95_70", flags)
        self.assertTrue(flags["quick_pruning"])
        for k, v in flags.items():
            if k != "quick_pruning":
                self.assertFalse(v, f"Heuristic v2.2 rule {k!r} must default OFF after blind ship-gate rollback")
        all_on = set_dsp_v22_flags(enable_all=True)
        self.assertTrue(all(all_on.values()))
        with self.assertRaises(KeyError):
            set_dsp_v22_flags({"no_such_rule": False})

        # Verify default 130 ms pre-pad / 105 ms post-pad protects initial bursts & final codas
        sig = np.zeros(int(1.20 * RATE), dtype=np.float32)
        s0, s1 = int(0.40 * RATE), int(0.75 * RATE)
        sig[s0:s1] = _voiced_vowel(s1 - s0, 200.0, (500.0, 1500.0, 2500.0)).astype(np.float32)
        trimmed, off = trim_silence_16k(sig, RATE)
        self.assertAlmostEqual(off / RATE, 0.40 - 0.130, delta=0.015)
        self.assertAlmostEqual((off + trimmed.size) / RATE, 0.75 + 0.105, delta=0.015)


if __name__ == "__main__":
    unittest.main()
