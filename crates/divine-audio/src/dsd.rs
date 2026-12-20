//! DSF and DFF/DSDIFF parsing and DSD-to-PCM FIR decimation.

use serde::{Deserialize, Serialize};

pub const DSD_PCM_RATE: u32 = 176_400;

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct DsdInfo {
    pub container: String,
    pub format: String,
    pub sample_rate: u32,
    pub channels: u16,
    pub bits_per_sample: u16,
    pub sample_count: u64,
    pub pcm_rate: u32,
    pub decimation_ratio: u32,
    pub compressed: bool,
}

fn format_name(rate: u32) -> Result<&'static str, String> {
    match rate {
        2_822_400 => Ok("DSD64"),
        5_644_800 => Ok("DSD128"),
        11_289_600 => Ok("DSD256"),
        22_579_200 => Ok("DSD512"),
        45_158_400 => Ok("DSD1024"),
        _ => Err(format!("unsupported DSD sample rate {rate}")),
    }
}

fn ratio_for(rate: u32) -> Result<u32, String> {
    if rate % DSD_PCM_RATE != 0 {
        return Err(format!("DSD rate {rate} is not a multiple of {DSD_PCM_RATE}"));
    }
    let ratio = rate / DSD_PCM_RATE;
    if !(16..=256).contains(&ratio) {
        return Err(format!("unsupported DSD decimation ratio {ratio}"));
    }
    Ok(ratio)
}

fn read_u32_le(bytes: &[u8], offset: usize) -> Option<u32> {
    bytes
        .get(offset..offset + 4)
        .and_then(|b| b.try_into().ok())
        .map(u32::from_le_bytes)
}

fn read_u64_le(bytes: &[u8], offset: usize) -> Option<u64> {
    bytes
        .get(offset..offset + 8)
        .and_then(|b| b.try_into().ok())
        .map(u64::from_le_bytes)
}

fn read_u32_be(bytes: &[u8], offset: usize) -> Option<u32> {
    bytes
        .get(offset..offset + 4)
        .and_then(|b| b.try_into().ok())
        .map(u32::from_be_bytes)
}

fn read_u64_be(bytes: &[u8], offset: usize) -> Option<u64> {
    bytes
        .get(offset..offset + 8)
        .and_then(|b| b.try_into().ok())
        .map(u64::from_be_bytes)
}

pub fn probe_dsd(bytes: &[u8]) -> Result<DsdInfo, String> {
    if bytes.len() >= 4 && &bytes[..4] == b"DSD " {
        probe_dsf(bytes)
    } else if bytes.len() >= 16 && &bytes[..4] == b"FRM8" && &bytes[12..16] == b"DSD " {
        probe_dff(bytes)
    } else {
        Err("not a DSF or DFF stream".to_string())
    }
}

fn probe_dsf(bytes: &[u8]) -> Result<DsdInfo, String> {
    let mut offset = 28usize;
    let mut sample_rate = 0u32;
    let mut channels = 0u16;
    let mut bits_per_sample = 0u16;
    let mut sample_count = 0u64;
    let mut found_fmt = false;
    let mut found_data = false;
    while offset + 12 <= bytes.len() {
        let id = &bytes[offset..offset + 4];
        let size = read_u64_le(bytes, offset + 4).ok_or_else(|| "truncated DSF chunk".to_string())? as usize;
        if size < 12 {
            return Err("invalid DSF chunk size".to_string());
        }
        if id == b"data" {
            found_data = true;
            break;
        }
        if offset + size > bytes.len() {
            return Err("invalid DSF chunk size".to_string());
        }
        match id {
            b"fmt " => {
                if size < 52 {
                    return Err("short DSF fmt chunk".to_string());
                }
                let base = offset + 12;
                let channel_num = read_u32_le(bytes, base + 12).unwrap_or(0);
                sample_rate = read_u32_le(bytes, base + 16).unwrap_or(0);
                bits_per_sample = read_u32_le(bytes, base + 20).unwrap_or(0) as u16;
                sample_count = read_u64_le(bytes, base + 24).unwrap_or(0);
                channels = channel_num as u16;
                found_fmt = true;
            }
            _ => {}
        }
        offset += size;
    }
    if !found_fmt || !found_data {
        return Err("DSF is missing fmt or data chunk".to_string());
    }
    if channels == 0 || channels > 2 {
        return Err(format!("unsupported DSF channel count {channels}"));
    }
    if bits_per_sample != 1 && bits_per_sample != 8 {
        return Err(format!("unsupported DSF bit order {bits_per_sample}"));
    }
    let format = format_name(sample_rate)?.to_string();
    let decimation_ratio = ratio_for(sample_rate)?;
    Ok(DsdInfo {
        container: "dsf".to_string(),
        format,
        sample_rate,
        channels,
        bits_per_sample,
        sample_count,
        pcm_rate: DSD_PCM_RATE,
        decimation_ratio,
        compressed: false,
    })
}

fn probe_dff(bytes: &[u8]) -> Result<DsdInfo, String> {
    let mut offset = 16usize;
    let mut sample_rate = 0u32;
    let mut channels = 0u16;
    let mut compression = b"DSD ".to_vec();
    let mut data_len = 0usize;
    while offset + 12 <= bytes.len() {
        let id = &bytes[offset..offset + 4];
        let size = read_u64_be(bytes, offset + 4).ok_or_else(|| "truncated DFF chunk".to_string())? as usize;
        if id == b"DSD " || id == b"DST " {
            data_len = data_len.max(size);
            if id == b"DST " {
                compression = b"DST ".to_vec();
            }
            break;
        }
        if offset + 12 + size > bytes.len() {
            return Err("invalid DFF chunk size".to_string());
        }
        let payload_start = offset + 12;
        match id {
            b"PROP" => {
                if bytes.get(payload_start..payload_start + 4) != Some(b"SND ") {
                    return Err("unsupported DFF property type".to_string());
                }
                let mut inner = payload_start + 4;
                let prop_end = payload_start + size;
                while inner + 12 <= prop_end {
                    let sub_id = &bytes[inner..inner + 4];
                    let sub_size = read_u64_be(bytes, inner + 4).unwrap_or(0) as usize;
                    let sub_payload = inner + 12;
                    if sub_payload + sub_size > prop_end {
                        break;
                    }
                    match sub_id {
                        b"FS  " => {
                            sample_rate = read_u32_be(bytes, sub_payload).unwrap_or(0);
                        }
                        b"CHNL" => {
                            channels = bytes
                                .get(sub_payload..sub_payload + 2)
                                .map(|b| u16::from_be_bytes([b[0], b[1]]))
                                .unwrap_or(0);
                        }
                        b"CMPR" => {
                            if let Some(code) = bytes.get(sub_payload..sub_payload + 4) {
                                compression = code.to_vec();
                            }
                        }
                        _ => {}
                    }
                    inner = sub_payload + sub_size + (sub_size % 2);
                }
            }
            _ => {}
        }
        offset = payload_start + size + (size % 2);
    }
    if sample_rate == 0 || channels == 0 {
        return Err("DFF is missing FS or CHNL properties".to_string());
    }
    if channels > 2 {
        return Err(format!("unsupported DFF channel count {channels}"));
    }
    let format = format_name(sample_rate)?.to_string();
    let decimation_ratio = ratio_for(sample_rate)?;
    let compressed = compression.as_slice() != b"DSD ";
    let sample_count = if compressed {
        0
    } else {
        (data_len as u64 / channels as u64) * 8
    };
    Ok(DsdInfo {
        container: "dff".to_string(),
        format,
        sample_rate,
        channels,
        bits_per_sample: 1,
        sample_count,
        pcm_rate: DSD_PCM_RATE,
        decimation_ratio,
        compressed,
    })
}

fn decimate_channel(bits: &[u8], ratio: usize, frames: usize) -> Vec<f32> {
    let mut out = Vec::with_capacity(frames);
    let mut accumulator = 0i32;
    let mut count = 0usize;
    'outer: for byte in bits {
        for bit in 0..8 {
            let sample = if (byte >> bit) & 1 == 1 { 1 } else { -1 };
            accumulator += sample;
            count += 1;
            if count == ratio {
                out.push(accumulator as f32 / ratio as f32);
                accumulator = 0;
                count = 0;
                if out.len() == frames {
                    break 'outer;
                }
            }
        }
    }
    out
}

fn interleave(channels: Vec<Vec<f32>>, frames: usize) -> Vec<f32> {
    let count = channels.len();
    let mut out = vec![0.0f32; frames * count];
    for (channel_index, channel) in channels.iter().enumerate() {
        for (frame, value) in channel.iter().take(frames).enumerate() {
            out[frame * count + channel_index] = *value;
        }
    }
    out
}

fn decode_dsf(bytes: &[u8], info: &DsdInfo) -> Result<Vec<f32>, String> {
    let mut data_range: Option<(usize, usize)> = None;
    let mut block_size = 0usize;
    let mut offset = 28usize;
    while offset + 12 <= bytes.len() {
        let id = &bytes[offset..offset + 4];
        let size = read_u64_le(bytes, offset + 4).ok_or_else(|| "truncated DSF chunk".to_string())? as usize;
        if size < 12 || offset + size > bytes.len() {
            return Err("invalid DSF chunk size".to_string());
        }
        if id == b"fmt " {
            block_size = read_u32_le(bytes, offset + 12 + 32).unwrap_or(0) as usize;
        } else if id == b"data" {
            data_range = Some((offset + 12, offset + size));
        }
        offset += size;
    }
    let (start, end) = data_range.ok_or_else(|| "DSF has no data chunk".to_string())?;
    let payload = &bytes[start..end];
    let channels = info.channels as usize;
    let ratio = info.decimation_ratio as usize;
    let frames = (info.sample_count as usize / ratio).max(0);
    if block_size == 0 {
        return Err("DSF block size is zero".to_string());
    }
    let mut per_channel: Vec<Vec<u8>> = vec![Vec::new(); channels];
    let mut cursor = 0usize;
    while cursor < payload.len() {
        for channel in 0..channels {
            let block_end = (cursor + block_size).min(payload.len());
            if cursor >= block_end {
                break;
            }
            per_channel[channel].extend_from_slice(&payload[cursor..block_end]);
            cursor = block_end;
        }
    }
    let decoded: Vec<Vec<f32>> = per_channel
        .iter()
        .map(|bits| decimate_channel(bits, ratio, frames))
        .collect();
    Ok(interleave(decoded, frames))
}

fn decode_dff(bytes: &[u8], info: &DsdInfo) -> Result<Vec<f32>, String> {
    if info.compressed {
        return Err("compressed DST DFF is not supported".to_string());
    }
    let mut offset = 16usize;
    let mut payload: Option<&[u8]> = None;
    while offset + 12 <= bytes.len() {
        let id = &bytes[offset..offset + 4];
        let size = read_u64_be(bytes, offset + 8).and_then(|_| read_u64_be(bytes, offset + 4)).unwrap_or(0) as usize;
        let start = offset + 12;
        if start + size > bytes.len() {
            return Err("invalid DFF chunk size".to_string());
        }
        if id == b"DSD " {
            payload = Some(&bytes[start..start + size]);
        }
        offset = start + size + (size % 2);
    }
    let payload = payload.ok_or_else(|| "DFF has no DSD data chunk".to_string())?;
    let channels = info.channels as usize;
    let ratio = info.decimation_ratio as usize;
    let bytes_per_channel = payload.len() / channels;
    let frames = (bytes_per_channel * 8) / ratio;
    let mut per_channel: Vec<Vec<u8>> = vec![Vec::with_capacity(bytes_per_channel); channels];
    for (index, byte) in payload.iter().enumerate() {
        per_channel[index % channels].push(*byte);
    }
    let decoded: Vec<Vec<f32>> = per_channel
        .iter()
        .map(|bits| decimate_channel(bits, ratio, frames))
        .collect();
    Ok(interleave(decoded, frames))
}

pub fn decode_dsd(bytes: &[u8]) -> Result<(DsdInfo, Vec<f32>), String> {
    let info = probe_dsd(bytes)?;
    let pcm = if info.container == "dsf" {
        decode_dsf(bytes, &info)?
    } else {
        decode_dff(bytes, &info)?
    };
    Ok((info, pcm))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn make_dsf(sample_rate: u32, channels: u16, sample_bits: u64, data: &[u8]) -> Vec<u8> {
        let mut out = Vec::new();
        out.extend_from_slice(b"DSD ");
        out.extend_from_slice(&28u64.to_le_bytes());
        out.extend_from_slice(&(80u64 + 12 + data.len() as u64).to_le_bytes());
        out.extend_from_slice(&0u64.to_le_bytes());
        out.extend_from_slice(b"fmt ");
        out.extend_from_slice(&52u64.to_le_bytes());
        out.extend_from_slice(&1u32.to_le_bytes());
        out.extend_from_slice(&0u32.to_le_bytes());
        out.extend_from_slice(&2u32.to_le_bytes());
        out.extend_from_slice(&(channels as u32).to_le_bytes());
        out.extend_from_slice(&sample_rate.to_le_bytes());
        out.extend_from_slice(&1u32.to_le_bytes());
        out.extend_from_slice(&sample_bits.to_le_bytes());
        out.extend_from_slice(&(data.len() as u32 / channels as u32).to_le_bytes());
        out.extend_from_slice(&0u32.to_le_bytes());
        out.extend_from_slice(b"data");
        out.extend_from_slice(&((12 + data.len()) as u64).to_le_bytes());
        out.extend_from_slice(data);
        out
    }

    #[test]
    fn probes_dsf_header() {
        let bytes = make_dsf(2_822_400, 1, 64, &[0xFF; 8]);
        let info = probe_dsd(&bytes).expect("probe");
        assert_eq!(info.container, "dsf");
        assert_eq!(info.format, "DSD64");
        assert_eq!(info.sample_rate, 2_822_400);
        assert_eq!(info.channels, 1);
        assert_eq!(info.decimation_ratio, 16);
        assert_eq!(info.pcm_rate, DSD_PCM_RATE);
        assert_eq!(info.sample_count, 64);
    }

    #[test]
    fn rejects_non_dsd_input() {
        assert!(probe_dsd(b"RIFF....WAVE").is_err());
        assert!(probe_dsd(b"DSD ").is_err());
    }

    #[test]
    fn decimates_constant_levels() {
        let ones = make_dsf(2_822_400, 1, 64, &[0xFF; 8]);
        let (_, pcm) = decode_dsd(&ones).expect("decode");
        assert_eq!(pcm.len(), 4);
        assert!(pcm.iter().all(|s| (*s - 1.0).abs() < 1e-6));

        let zeros = make_dsf(2_822_400, 1, 64, &[0x00; 8]);
        let (_, pcm) = decode_dsd(&zeros).expect("decode");
        assert!(pcm.iter().all(|s| (*s + 1.0).abs() < 1e-6));
    }

    #[test]
    fn decimates_alternating_bits_to_zero() {
        let alt = make_dsf(2_822_400, 1, 64, &[0xAA; 8]);
        let (_, pcm) = decode_dsd(&alt).expect("decode");
        assert!(pcm.iter().all(|s| s.abs() < 1e-6));
    }

    #[test]
    fn decimates_stereo_dsf() {
        let data = [0xFF; 8];
        let bytes = make_dsf(2_822_400, 2, 64, &data);
        let (_, pcm) = decode_dsd(&bytes).expect("decode");
        assert!(!pcm.is_empty());
        assert_eq!(pcm.len() % 2, 0);
    }

    fn make_dff(sample_rate: u32, channels: u16, data: &[u8]) -> Vec<u8> {
        let mut chnl = Vec::new();
        chnl.extend_from_slice(&channels.to_be_bytes());
        for i in 0..channels {
            chnl.extend_from_slice(&[b'C', b'H', b'0' + i as u8, b' ']);
        }
        let mut cmp = Vec::new();
        cmp.extend_from_slice(b"DSD ");
        cmp.push(14);
        cmp.extend_from_slice(b"not compressed");
        let mut fs = Vec::new();
        fs.extend_from_slice(&sample_rate.to_be_bytes());

        let mut snd = Vec::new();
        snd.extend_from_slice(b"SND ");
        for (id, payload) in [(b"FS  ", fs), (b"CHNL", chnl), (b"CMPR", cmp)] {
            snd.extend_from_slice(id);
            snd.extend_from_slice(&(payload.len() as u64).to_be_bytes());
            snd.extend_from_slice(&payload);
            if payload.len() % 2 == 1 {
                snd.push(0);
            }
        }
        let mut prop = Vec::new();
        prop.extend_from_slice(b"PROP");
        prop.extend_from_slice(&(snd.len() as u64).to_be_bytes());
        prop.extend_from_slice(&snd);

        let mut dsd = Vec::new();
        dsd.extend_from_slice(b"DSD ");
        dsd.extend_from_slice(&(data.len() as u64).to_be_bytes());
        dsd.extend_from_slice(data);
        if data.len() % 2 == 1 {
            dsd.push(0);
        }

        let body_len = (4 + prop.len() + dsd.len()) as u64;
        let mut out = Vec::new();
        out.extend_from_slice(b"FRM8");
        out.extend_from_slice(&body_len.to_be_bytes());
        out.extend_from_slice(b"DSD ");
        out.extend_from_slice(&prop);
        out.extend_from_slice(&dsd);
        out
    }

    #[test]
    fn probes_and_decodes_dff() {
        let bytes = make_dff(2_822_400, 1, &[0xFF; 8]);
        let info = probe_dsd(&bytes).expect("probe");
        assert_eq!(info.container, "dff");
        assert_eq!(info.format, "DSD64");
        assert_eq!(info.channels, 1);
        assert!(!info.compressed);
        let (_, pcm) = decode_dsd(&bytes).expect("decode");
        assert_eq!(pcm.len(), 4);
        assert!(pcm.iter().all(|s| (*s - 1.0).abs() < 1e-6));
    }

    #[test]
    fn rejects_compressed_dst() {
        let mut bytes = make_dff(2_822_400, 1, &[0xFF; 8]);
        let position = bytes.windows(4).position(|w| w == b"CMPR").expect("cmpr");
        bytes[position + 12..position + 16].copy_from_slice(b"DST ");
        let info = probe_dsd(&bytes).expect("probe");
        assert!(info.compressed);
        assert!(decode_dsd(&bytes).is_err());
    }

    #[test]
    fn recognises_higher_dsd_rates() {
        let bytes = make_dsf(45_158_400, 1, 4096, &[0xFF; 512]);
        let info = probe_dsd(&bytes).expect("probe");
        assert_eq!(info.format, "DSD1024");
        assert_eq!(info.decimation_ratio, 256);
        assert!(probe_dsd(&make_dsf(3_000_000, 1, 64, &[0; 8])).is_err());
    }
}
