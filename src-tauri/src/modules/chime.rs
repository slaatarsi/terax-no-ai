//! The notification sounds. They are computed when needed: ten recordings
//! would add about 2 MB to the bundle.

use std::f32::consts::{FRAC_PI_2, TAU};

const RATE: usize = 44_100;
const PEAK: f32 = 0.9;
/// Of the loudest tenth of a second, so that all sounds are about as loud.
const LOUDNESS: f32 = 0.24;

struct Instrument {
    /// Frequency ratio, gain, and share of the decay time of the note.
    partials: &'static [(f32, f32, f32)],
    attack: f32,
    /// The pitch starts at this ratio and slides to the note.
    glide: f32,
    /// Depth of a slow pulse in the volume.
    tremolo: f32,
    /// Noise of the strike.
    strike: f32,
}

/// Start in seconds, MIDI pitch, gain, decay in seconds, and pan from -1 to 1.
type Note = (f32, f32, f32, f32, f32);

struct Sound {
    /// Also in `NOTIFICATION_SOUNDS` of the settings store.
    id: &'static str,
    instrument: Instrument,
    notes: &'static [Note],
    room: f32,
    seconds: f32,
}

const SOUNDS: [Sound; 10] = [
    // Struck glass: a quick rising call, a gap, and a bright answer.
    Sound {
        id: "beacon",
        instrument: Instrument {
            partials: &[
                (1.0, 1.0, 1.0),
                (2.001, 0.35, 0.6),
                (2.76, 0.28, 0.35),
                (5.4, 0.12, 0.15),
            ],
            attack: 0.003,
            glide: 1.0,
            tremolo: 0.0,
            strike: 0.05,
        },
        notes: &[
            (0.0, 83.0, 0.75, 0.16, -0.3),
            (0.09, 90.0, 0.8, 0.16, 0.0),
            (0.18, 95.0, 0.9, 0.28, 0.3),
            (0.46, 92.0, 0.85, 0.22, -0.2),
            (0.60, 97.0, 1.0, 0.45, 0.2),
            (0.60, 85.0, 0.5, 0.55, 0.0),
        ],
        room: 0.3,
        seconds: 2.2,
    },
    // A warm chord that opens note by note.
    Sound {
        id: "aurora",
        instrument: Instrument {
            partials: &[
                (1.0, 1.0, 1.0),
                (1.004, 0.7, 1.0),
                (2.0, 0.4, 0.8),
                (3.0, 0.18, 0.6),
                (4.01, 0.08, 0.5),
            ],
            attack: 0.045,
            glide: 1.0,
            tremolo: 0.2,
            strike: 0.0,
        },
        notes: &[
            (0.0, 74.0, 0.8, 0.8, 0.0),
            (0.13, 81.0, 0.8, 0.7, -0.5),
            (0.26, 86.0, 0.8, 0.7, 0.5),
            (0.39, 90.0, 0.8, 0.7, -0.3),
            (0.56, 92.0, 0.9, 0.8, 0.3),
        ],
        room: 0.55,
        seconds: 3.0,
    },
    // Thumb piano: a playful run.
    Sound {
        id: "kalimba",
        instrument: Instrument {
            partials: &[
                (1.0, 1.0, 1.0),
                (2.0, 0.15, 0.7),
                (5.42, 0.25, 0.16),
                (8.9, 0.08, 0.08),
            ],
            attack: 0.002,
            glide: 1.0,
            tremolo: 0.0,
            strike: 0.2,
        },
        notes: &[
            (0.0, 79.0, 0.8, 0.3, -0.4),
            (0.09, 84.0, 0.8, 0.3, 0.3),
            (0.18, 86.0, 0.85, 0.3, -0.2),
            (0.27, 91.0, 1.0, 0.35, 0.4),
            (0.48, 88.0, 0.85, 0.35, -0.3),
            (0.63, 96.0, 1.0, 0.45, 0.2),
        ],
        room: 0.22,
        seconds: 2.0,
    },
    // Rosewood bars in an off-beat rhythm.
    Sound {
        id: "marimba",
        instrument: Instrument {
            partials: &[(1.0, 1.0, 1.0), (3.98, 0.35, 0.3), (9.9, 0.12, 0.1)],
            attack: 0.002,
            glide: 1.0,
            tremolo: 0.0,
            strike: 0.3,
        },
        notes: &[
            (0.0, 76.0, 1.0, 0.18, -0.3),
            (0.12, 76.0, 0.6, 0.14, -0.3),
            (0.24, 83.0, 1.0, 0.2, 0.2),
            (0.48, 81.0, 0.8, 0.18, -0.1),
            (0.60, 88.0, 1.0, 0.28, 0.3),
            (0.60, 76.0, 0.7, 0.3, -0.3),
        ],
        room: 0.2,
        seconds: 1.8,
    },
    // Water drops: each note bends upwards.
    Sound {
        id: "droplet",
        instrument: Instrument {
            partials: &[(1.0, 1.0, 1.0), (2.0, 0.12, 0.6)],
            attack: 0.004,
            glide: 0.45,
            tremolo: 0.0,
            strike: 0.0,
        },
        notes: &[
            (0.0, 84.0, 0.9, 0.09, -0.5),
            (0.13, 91.0, 0.9, 0.09, 0.4),
            (0.36, 88.0, 0.9, 0.09, -0.2),
            (0.49, 96.0, 1.0, 0.14, 0.3),
        ],
        room: 0.45,
        seconds: 1.8,
    },
    // A falling sparkle that jumps back up.
    Sound {
        id: "crystal",
        instrument: Instrument {
            partials: &[(1.0, 1.0, 1.0), (1.003, 0.5, 1.0), (2.76, 0.2, 0.4)],
            attack: 0.002,
            glide: 1.0,
            tremolo: 0.0,
            strike: 0.04,
        },
        notes: &[
            (0.0, 103.0, 0.7, 0.3, 0.6),
            (0.07, 100.0, 0.75, 0.3, 0.3),
            (0.14, 98.0, 0.8, 0.3, 0.0),
            (0.21, 95.0, 0.85, 0.3, -0.3),
            (0.28, 91.0, 0.9, 0.4, -0.6),
            (0.52, 103.0, 0.9, 0.5, 0.2),
        ],
        room: 0.45,
        seconds: 2.4,
    },
    // Two singing bowls with a slow shimmer.
    Sound {
        id: "temple",
        instrument: Instrument {
            partials: &[
                (1.0, 1.0, 1.0),
                (1.005, 0.8, 1.0),
                (2.71, 0.5, 0.6),
                (5.15, 0.25, 0.3),
                (8.2, 0.1, 0.12),
            ],
            attack: 0.004,
            glide: 1.0,
            tremolo: 0.0,
            strike: 0.1,
        },
        notes: &[(0.0, 69.0, 1.0, 0.9, -0.3), (0.42, 76.0, 0.9, 1.0, 0.3)],
        room: 0.4,
        seconds: 3.2,
    },
    // Two deep-sea pings, each with fading echoes.
    Sound {
        id: "sonar",
        instrument: Instrument {
            partials: &[(1.0, 1.0, 1.0), (2.0, 0.08, 0.5), (3.0, 0.05, 0.3)],
            attack: 0.006,
            glide: 1.06,
            tremolo: 0.0,
            strike: 0.0,
        },
        notes: &[
            (0.0, 88.0, 1.0, 0.25, 0.0),
            (0.2, 88.0, 0.3, 0.25, -0.8),
            (0.4, 88.0, 0.12, 0.25, 0.8),
            (0.7, 93.0, 1.0, 0.3, 0.0),
            (0.9, 93.0, 0.3, 0.3, 0.8),
            (1.1, 93.0, 0.12, 0.3, -0.8),
        ],
        room: 0.55,
        seconds: 2.6,
    },
    // A synthesizer that jumps between octaves from side to side.
    Sound {
        id: "orbit",
        instrument: Instrument {
            partials: &[
                (1.0, 1.0, 1.0),
                (3.0, 0.33, 0.6),
                (5.0, 0.2, 0.4),
                (7.0, 0.12, 0.3),
            ],
            attack: 0.003,
            glide: 1.0,
            tremolo: 0.0,
            strike: 0.0,
        },
        notes: &[
            (0.0, 76.0, 0.8, 0.07, -0.8),
            (0.07, 88.0, 0.7, 0.07, 0.8),
            (0.14, 79.0, 0.8, 0.07, -0.6),
            (0.21, 91.0, 0.7, 0.07, 0.6),
            (0.28, 83.0, 0.9, 0.07, -0.4),
            (0.35, 95.0, 0.8, 0.07, 0.4),
            (0.49, 88.0, 1.0, 0.25, 0.0),
        ],
        room: 0.28,
        seconds: 1.6,
    },
    // Plucked strings: a fast sweep up to a held note.
    Sound {
        id: "harp",
        instrument: Instrument {
            partials: &[
                (1.0, 1.0, 1.0),
                (2.0, 0.5, 0.7),
                (3.0, 0.3, 0.5),
                (4.0, 0.18, 0.4),
                (5.0, 0.1, 0.3),
                (6.0, 0.06, 0.25),
            ],
            attack: 0.002,
            glide: 1.0,
            tremolo: 0.0,
            strike: 0.08,
        },
        notes: &[
            (0.0, 74.0, 0.7, 0.5, -0.6),
            (0.055, 78.0, 0.7, 0.5, -0.4),
            (0.11, 81.0, 0.75, 0.5, -0.2),
            (0.165, 85.0, 0.75, 0.5, 0.0),
            (0.22, 88.0, 0.8, 0.5, 0.2),
            (0.275, 93.0, 0.85, 0.5, 0.4),
            (0.45, 98.0, 1.0, 0.6, 0.1),
        ],
        room: 0.38,
        seconds: 2.4,
    },
];

/// A stereo WAV file, or `None` for an unknown sound.
pub fn wav(id: &str) -> Option<Vec<u8>> {
    let sound = SOUNDS.iter().find(|sound| sound.id == id)?;
    Some(encode(&render(sound)))
}

fn render(sound: &Sound) -> [Vec<f32>; 2] {
    let len = (sound.seconds * RATE as f32) as usize;
    let mut out = [vec![0.0; len], vec![0.0; len]];
    for note in sound.notes {
        add_note(&mut out, &sound.instrument, note);
    }
    for (channel, samples) in out.iter_mut().enumerate() {
        add_room(samples, sound.room, channel * 23);
        let fade = RATE / 4;
        for (left, sample) in samples.iter_mut().rev().take(fade).enumerate() {
            *sample *= left as f32 / fade as f32;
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
    let mut noise = 0x9e37_79b9_u32;
    let mut phase = 0.0_f64;
    for index in start..out[0].len() {
        let t = (index - start) as f32 / RATE as f32;
        if t > decay * 8.0 {
            break;
        }
        let mut sample = 0.0;
        for &(ratio, level, share) in instrument.partials {
            // Higher ones would come out as wrong tones.
            if hz * ratio < 18_000.0 {
                let turn = (phase * f64::from(ratio)).fract() as f32;
                sample += level * (-t / (decay * share)).exp() * (TAU * turn).sin();
            }
        }
        noise ^= noise << 13;
        noise ^= noise >> 17;
        noise ^= noise << 5;
        let hiss = noise as f32 / u32::MAX as f32 * 2.0 - 1.0;
        sample += instrument.strike * hiss * (-t / 0.006).exp();
        sample *= gain * (t / instrument.attack).min(1.0);
        sample *= 1.0 - instrument.tremolo * (0.5 - 0.5 * (TAU * 5.5 * t).cos());
        out[0][index] += sample * left;
        out[1][index] += sample * right;
        let bend = 1.0 + (instrument.glide - 1.0) * (-t / 0.03).exp();
        phase += f64::from(hz * bend) / RATE as f64;
    }
}

/// Schroeder reverb. The spread makes the two channels differ, which gives
/// the room its width.
fn add_room(samples: &mut [f32], room: f32, spread: usize) {
    let mut wet = vec![0.0; samples.len()];
    for delay in [1116, 1188, 1277, 1356, 1422, 1491] {
        let mut line = vec![0.0; delay + spread];
        let mut damped = 0.0;
        for (index, (&dry, wet)) in samples.iter().zip(&mut wet).enumerate() {
            let slot = index % line.len();
            let echo: f32 = line[slot];
            damped = echo * 0.7 + damped * 0.3;
            line[slot] = dry + damped * 0.82;
            *wet += echo;
        }
    }
    for delay in [556, 441, 341] {
        let mut line = vec![0.0; delay + spread];
        for (index, wet) in wet.iter_mut().enumerate() {
            let slot = index % line.len();
            let echo: f32 = line[slot];
            line[slot] = *wet + echo * 0.5;
            *wet = echo - *wet * 0.5;
        }
    }
    for (sample, wet) in samples.iter_mut().zip(wet) {
        *sample += wet * room * 0.25;
    }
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
            out.extend_from_slice(&((sample * 32_767.0) as i16).to_le_bytes());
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
            assert!(loudness > 0.15, "{}: loudness {loudness}", sound.id);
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
        let wav = wav("beacon").unwrap();
        assert_eq!(wav[4..8], (wav.len() as u32 - 8).to_le_bytes());
        assert_eq!(wav[40..44], (wav.len() as u32 - 44).to_le_bytes());
        assert!(super::wav("unknown").is_none());
    }
}
