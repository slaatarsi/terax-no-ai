//! The notification sounds. They are computed when needed: ten recordings
//! would add about 5 MB to the bundle.
//!
//! What keeps them pleasant: one to three notes, most energy below 1.5 kHz, a
//! rounded attack, few and quickly fading overtones, and a smooth room.

use std::f32::consts::{FRAC_PI_2, PI, TAU};

const RATE: usize = 48_000;
const SECONDS: f32 = 2.8;
const PEAK: f32 = 0.7;
/// Of the loudest tenth of a second, so that all sounds are about as loud.
const LOUDNESS: f32 = 0.17;

struct Instrument {
    /// Frequency ratio, gain, and share of the decay time of the note.
    partials: &'static [(f32, f32, f32)],
    attack: f32,
    /// The pitch starts at this ratio and slides to the note.
    glide: f32,
    /// Depth of a slow pulse in the volume.
    tremolo: f32,
    /// Muffled noise of the mallet or finger.
    touch: f32,
}

/// Start in seconds, MIDI pitch, gain, decay in seconds, and pan from -1 to 1.
type Note = (f32, f32, f32, f32, f32);

struct Sound {
    /// Also in `NOTIFICATION_SOUNDS` of the settings store.
    id: &'static str,
    instrument: Instrument,
    notes: &'static [Note],
    /// Energy of the room compared with the notes.
    room: f32,
}

const SOUNDS: [Sound; 10] = [
    // Soft mallet on glass: a rising fifth.
    Sound {
        id: "pearl",
        instrument: Instrument {
            partials: &[
                (1.0, 1.0, 1.0),
                (2.0, 0.16, 0.6),
                (2.76, 0.1, 0.22),
                (4.07, 0.05, 0.1),
            ],
            attack: 0.005,
            glide: 1.0,
            tremolo: 0.0,
            touch: 0.1,
        },
        notes: &[
            (0.0, 74.0, 0.8, 0.3, -0.15),
            (0.13, 81.0, 1.0, 0.42, 0.15),
            (0.13, 69.0, 0.3, 0.45, 0.0),
        ],
        room: 0.22,
    },
    // Felt mallet on wood: two low, round notes.
    Sound {
        id: "velvet",
        instrument: Instrument {
            partials: &[(1.0, 1.0, 1.0), (3.93, 0.12, 0.14), (2.0, 0.06, 0.5)],
            attack: 0.006,
            glide: 1.0,
            tremolo: 0.0,
            touch: 0.22,
        },
        notes: &[(0.0, 69.0, 0.9, 0.22, -0.15), (0.15, 76.0, 1.0, 0.32, 0.15)],
        room: 0.16,
    },
    // Vibraphone: an open chord, gently rolled.
    Sound {
        id: "opal",
        instrument: Instrument {
            partials: &[(1.0, 1.0, 1.0), (4.0, 0.09, 0.25), (2.0, 0.05, 0.7)],
            attack: 0.008,
            glide: 1.0,
            tremolo: 0.18,
            touch: 0.06,
        },
        notes: &[
            (0.0, 67.0, 0.8, 0.55, -0.3),
            (0.07, 74.0, 0.8, 0.55, 0.0),
            (0.14, 83.0, 0.75, 0.6, 0.3),
        ],
        room: 0.25,
    },
    // A round water drop and its answer.
    Sound {
        id: "dew",
        instrument: Instrument {
            partials: &[(1.0, 1.0, 1.0), (2.0, 0.05, 0.5)],
            attack: 0.007,
            glide: 0.72,
            tremolo: 0.0,
            touch: 0.0,
        },
        notes: &[(0.0, 76.0, 0.9, 0.11, -0.2), (0.16, 83.0, 1.0, 0.17, 0.2)],
        room: 0.3,
    },
    // A breath of light: two notes that swell.
    Sound {
        id: "halo",
        instrument: Instrument {
            partials: &[
                (1.0, 1.0, 1.0),
                (1.0025, 0.6, 1.0),
                (2.0, 0.18, 0.8),
                (3.0, 0.05, 0.6),
            ],
            attack: 0.07,
            glide: 1.0,
            tremolo: 0.0,
            touch: 0.0,
        },
        notes: &[
            (0.0, 69.0, 0.8, 0.42, -0.25),
            (0.2, 76.0, 0.9, 0.5, 0.25),
            (0.2, 81.0, 0.35, 0.45, 0.0),
        ],
        room: 0.45,
    },
    // Electric piano: a warm chord with a high note.
    Sound {
        id: "ember",
        instrument: Instrument {
            partials: &[
                (1.0, 1.0, 1.0),
                (2.0, 0.22, 0.5),
                (3.0, 0.07, 0.35),
                (7.0, 0.035, 0.08),
            ],
            attack: 0.004,
            glide: 1.0,
            tremolo: 0.08,
            touch: 0.08,
        },
        notes: &[
            (0.0, 65.0, 0.7, 0.5, -0.2),
            (0.0, 72.0, 0.7, 0.5, 0.1),
            (0.16, 79.0, 0.9, 0.55, 0.2),
        ],
        room: 0.18,
    },
    // Nylon strings: three light plucks.
    Sound {
        id: "silk",
        instrument: Instrument {
            partials: &[
                (1.0, 1.0, 1.0),
                (2.0, 0.32, 0.6),
                (3.0, 0.14, 0.42),
                (4.0, 0.06, 0.3),
                (5.0, 0.025, 0.22),
            ],
            attack: 0.004,
            glide: 1.0,
            tremolo: 0.0,
            touch: 0.12,
        },
        notes: &[
            (0.0, 69.0, 0.75, 0.32, -0.25),
            (0.095, 73.0, 0.8, 0.32, 0.0),
            (0.19, 80.0, 1.0, 0.42, 0.25),
        ],
        room: 0.2,
    },
    // One clear bell with its octave below.
    Sound {
        id: "lumen",
        instrument: Instrument {
            partials: &[
                (1.0, 1.0, 1.0),
                (1.0018, 0.35, 1.0),
                (2.0, 0.14, 0.55),
                (3.01, 0.06, 0.25),
            ],
            attack: 0.005,
            glide: 1.0,
            tremolo: 0.0,
            touch: 0.05,
        },
        notes: &[(0.0, 81.0, 1.0, 0.55, 0.05), (0.0, 69.0, 0.45, 0.6, -0.05)],
        room: 0.32,
    },
    // A singing bowl, deep and slow.
    Sound {
        id: "haven",
        instrument: Instrument {
            partials: &[
                (1.0, 1.0, 1.0),
                (1.004, 0.55, 1.0),
                (2.71, 0.16, 0.45),
                (5.15, 0.03, 0.15),
            ],
            attack: 0.014,
            glide: 1.0,
            tremolo: 0.0,
            touch: 0.06,
        },
        notes: &[(0.0, 64.0, 1.0, 0.7, 0.0), (0.02, 71.0, 0.35, 0.6, 0.1)],
        room: 0.35,
    },
    // Thumb piano: a small skip upwards.
    Sound {
        id: "petal",
        instrument: Instrument {
            partials: &[(1.0, 1.0, 1.0), (2.0, 0.07, 0.6), (5.4, 0.05, 0.07)],
            attack: 0.004,
            glide: 1.0,
            tremolo: 0.0,
            touch: 0.16,
        },
        notes: &[
            (0.0, 74.0, 0.8, 0.2, -0.2),
            (0.09, 78.0, 0.75, 0.2, 0.05),
            (0.22, 81.0, 1.0, 0.34, 0.2),
        ],
        room: 0.18,
    },
];

/// A stereo WAV file, or `None` for an unknown sound.
pub fn wav(id: &str) -> Option<Vec<u8>> {
    let sound = SOUNDS.iter().find(|sound| sound.id == id)?;
    Some(encode(&render(sound)))
}

fn render(sound: &Sound) -> [Vec<f32>; 2] {
    let len = (SECONDS * RATE as f32) as usize;
    let mut out = [vec![0.0; len], vec![0.0; len]];
    for note in sound.notes {
        add_note(&mut out, &sound.instrument, note);
    }
    let wet = room(&out);
    let gain = (sound.room * energy(&out) / energy(&wet)).sqrt();
    let fade = len / 4;
    for (dry, wet) in out.iter_mut().zip(&wet) {
        for (index, (dry, wet)) in dry.iter_mut().zip(wet).enumerate() {
            let left = ((len - 1 - index) as f32 / fade as f32).min(1.0);
            *dry = (*dry + wet * gain) * (0.5 - 0.5 * (PI * left).cos());
        }
    }
    let gain = (PEAK / peak(&out)).min(LOUDNESS / loudness(&out));
    out.iter_mut().flatten().for_each(|sample| *sample *= gain);
    out
}

fn add_note(
    out: &mut [Vec<f32>; 2],
    instrument: &Instrument,
    &(start, pitch, gain, decay, pan): &Note,
) {
    let hz = 440.0 * ((pitch - 69.0) / 12.0).exp2();
    let (right, left) = ((pan + 1.0) / 2.0 * FRAC_PI_2).sin_cos();
    let start = (start * RATE as f32) as usize;
    let [out_left, out_right] = out;
    // Slightly out of tune with each other, which makes the note wide.
    for (out, level, detune) in [(out_left, left, 0.9996), (out_right, right, 1.0004)] {
        let mut noise = 0x9e37_79b9_u32;
        let mut muffled = [0.0_f32; 2];
        let mut phase = 0.0_f64;
        for (index, out) in out[start..].iter_mut().enumerate() {
            let t = index as f32 / RATE as f32;
            let mut sample = 0.0;
            for &(ratio, level, share) in instrument.partials {
                let turn = (phase * f64::from(ratio)).fract() as f32;
                sample += level * (-t / (decay * share)).exp() * (TAU * turn).sin();
            }
            noise ^= noise << 13;
            noise ^= noise >> 17;
            noise ^= noise << 5;
            let hiss = noise as f32 / u32::MAX as f32 * 2.0 - 1.0;
            muffled[0] += 0.12 * (hiss - muffled[0]);
            muffled[1] += 0.12 * (muffled[0] - muffled[1]);
            sample += instrument.touch * 4.0 * muffled[1] * (-t / 0.012).exp();
            sample *= 0.5 - 0.5 * (PI * (t / instrument.attack).min(1.0)).cos();
            sample *= 1.0 - instrument.tremolo * (0.5 - 0.5 * (TAU * 4.5 * t).cos());
            *out += sample * gain * level;
            let bend = 1.0 + (instrument.glide - 1.0) * (-t / 0.025).exp();
            phase += f64::from(hz * bend * detune) / RATE as f64;
        }
    }
}

/// A feedback delay network: eight echoes that feed each other become so dense
/// that no single one rings.
fn room(dry: &[Vec<f32>; 2]) -> [Vec<f32>; 2] {
    const DELAYS: [usize; 8] = [1439, 1667, 1931, 2203, 2503, 2803, 3203, 3571];
    const FADE_SECONDS: f32 = 1.5;
    let input = [0, 1].map(|side| {
        let mut samples = dry[side].clone();
        for delay in [
            142 + side * 9,
            379 + side * 14,
            107 + side * 6,
            277 + side * 10,
        ] {
            let mut line = vec![0.0; delay];
            for (index, sample) in samples.iter_mut().enumerate() {
                let slot = index % delay;
                let echo: f32 = line[slot];
                line[slot] = *sample + echo * 0.65;
                *sample = echo - line[slot] * 0.65;
            }
        }
        samples
    });
    let mut lines = DELAYS.map(|delay| vec![0.0_f32; delay]);
    let mut damped = [0.0_f32; 8];
    let mut wet = [vec![0.0; dry[0].len()], vec![0.0; dry[0].len()]];
    for index in 0..dry[0].len() {
        for (line, (damped, delay)) in damped.iter_mut().zip(DELAYS).enumerate() {
            *damped += 0.45 * (lines[line][index % delay] - *damped);
        }
        let shared = damped.iter().sum::<f32>() / 4.0;
        for (line, delay) in DELAYS.into_iter().enumerate() {
            let side = line % 2;
            let sign = if line % 4 < 2 { 1.0 } else { -1.0 };
            wet[side][index] += sign * damped[line];
            let keep = 0.001_f32.powf(delay as f32 / RATE as f32 / FADE_SECONDS);
            lines[line][index % delay] = input[side][index] + keep * (damped[line] - shared);
        }
    }
    wet
}

fn energy(channels: &[Vec<f32>; 2]) -> f32 {
    channels
        .iter()
        .flatten()
        .map(|sample| sample * sample)
        .sum()
}

fn peak(channels: &[Vec<f32>; 2]) -> f32 {
    channels
        .iter()
        .flatten()
        .fold(0.0, |max, sample| max.max(sample.abs()))
}

fn loudness(channels: &[Vec<f32>; 2]) -> f32 {
    let window = RATE / 10;
    channels[0]
        .chunks(window)
        .zip(channels[1].chunks(window))
        .map(|(left, right)| {
            let power: f32 = left.iter().chain(right).map(|sample| sample * sample).sum();
            (power / (window * 2) as f32).sqrt()
        })
        .fold(0.0, f32::max)
}

fn encode([left, right]: &[Vec<f32>; 2]) -> Vec<u8> {
    let size = (left.len() * 4) as u32;
    let rate = RATE as u32;
    let mut out = Vec::with_capacity(44 + size as usize);
    out.extend_from_slice(b"RIFF");
    out.extend_from_slice(&(36 + size).to_le_bytes());
    out.extend_from_slice(b"WAVEfmt ");
    out.extend_from_slice(&16u32.to_le_bytes());
    out.extend_from_slice(&1u16.to_le_bytes()); // PCM
    out.extend_from_slice(&2u16.to_le_bytes()); // channels
    out.extend_from_slice(&rate.to_le_bytes());
    out.extend_from_slice(&(rate * 4).to_le_bytes());
    out.extend_from_slice(&4u16.to_le_bytes()); // bytes per frame
    out.extend_from_slice(&16u16.to_le_bytes()); // bits per sample
    out.extend_from_slice(b"data");
    out.extend_from_slice(&size.to_le_bytes());
    for (left, right) in left.iter().zip(right) {
        for sample in [left, right] {
            out.extend_from_slice(&((sample * 32_767.0).round() as i16).to_le_bytes());
        }
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn sounds_are_loud_and_do_not_clip() {
        for sound in &SOUNDS {
            let out = render(sound);
            let (peak, loudness) = (peak(&out), loudness(&out));
            assert!(peak <= PEAK + 0.001, "{}: peak {peak}", sound.id);
            assert!(loudness > 0.12, "{}: loudness {loudness}", sound.id);
        }
    }

    #[test]
    fn settings_offer_exactly_these_sounds() {
        let store = include_str!("../../../src/modules/settings/store.ts");
        let list = store
            .split_once("NOTIFICATION_SOUNDS = [")
            .and_then(|(_, rest)| rest.split_once(']'))
            .expect("the list of the settings")
            .0;
        let offered: Vec<_> = list.split('"').skip(1).step_by(2).collect();
        assert_eq!(offered, SOUNDS.map(|sound| sound.id));
    }

    #[test]
    fn wav_has_the_size_it_states() {
        let wav = wav("pearl").unwrap();
        assert_eq!(wav[4..8], (wav.len() as u32 - 8).to_le_bytes());
        assert_eq!(wav[40..44], (wav.len() as u32 - 44).to_le_bytes());
        assert!(super::wav("unknown").is_none());
    }
}
