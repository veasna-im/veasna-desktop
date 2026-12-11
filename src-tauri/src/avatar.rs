//! Profile pictures (PROTOCOL §4.6): any common picture in, a 512 × 512 JPEG out. Decoding and
//! encoding again keeps only the pixels, so no metadata (EXIF, GPS, XMP, text chunks) is sent.

use image::{ImageReader, imageops::FilterType};
use std::io::Cursor;

/// Side of the square sent.
pub const SIDE: u32 = 512;
/// The protocol's limit for the picture's blob, with room for the blob's own overhead.
const MAX_BYTES: usize = 500 * 1024;
/// Pictures bigger than this are refused before decoding.
const MAX_INPUT: usize = 40 * 1024 * 1024;

/// Cuts the middle square of a picture, scales it to 512 × 512 and encodes it as JPEG.
pub fn square_jpeg(input: &[u8]) -> Result<Vec<u8>, String> {
    if input.len() > MAX_INPUT {
        return Err("That picture is too big. Pick one under 40 MB.".into());
    }
    let img = ImageReader::new(Cursor::new(input))
        .with_guessed_format()
        .ok()
        .and_then(|r| r.decode().ok())
        .ok_or("That file isn't a picture Veasna Lite can read. Use a JPEG, PNG, WebP or GIF.")?;
    let (w, h) = (img.width(), img.height());
    let side = w.min(h);
    if side == 0 {
        return Err("That picture is empty.".into());
    }
    let square = img.crop_imm((w - side) / 2, (h - side) / 2, side, side);
    let rgb = square.resize_exact(SIDE, SIDE, FilterType::Lanczos3).to_rgb8();
    for quality in [85u8, 75, 60, 45] {
        let mut out = Vec::new();
        let enc = image::codecs::jpeg::JpegEncoder::new_with_quality(&mut out, quality);
        rgb.write_with_encoder(enc).map_err(|_| "Could not prepare the picture.".to_string())?;
        if out.len() <= MAX_BYTES {
            return Ok(out);
        }
    }
    Err("Could not make that picture small enough. Try another one.".into())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn any_picture_becomes_a_square_jpeg_without_metadata() {
        let img =
            image::RgbImage::from_fn(900, 600, |x, y| image::Rgb([(x % 256) as u8, (y % 256) as u8, 90]));
        let mut png = Vec::new();
        img.write_to(&mut Cursor::new(&mut png), image::ImageFormat::Png).expect("png");
        let jpeg = square_jpeg(&png).expect("jpeg");
        assert_eq!(&jpeg[..2], &[0xFF, 0xD8]);
        // No EXIF (APP1) segment.
        assert!(!jpeg.windows(4).any(|w| w == b"Exif"));
        let back = image::load_from_memory(&jpeg).expect("decode");
        assert_eq!((back.width(), back.height()), (SIDE, SIDE));
        assert!(square_jpeg(b"not a picture").is_err());
    }
}
