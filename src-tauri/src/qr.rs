//! QR codes for contact links: drawing one, and reading one from a picture.

use std::path::Path;

/// The link as an SVG QR code, dark on light, with a quiet zone.
pub fn svg(text: &str) -> Result<String, String> {
    let code = qrcode::QrCode::with_error_correction_level(text.as_bytes(), qrcode::EcLevel::L)
        .map_err(|_| "Your link is too long for a QR code. Copy the link instead.".to_string())?;
    Ok(code
        .render::<qrcode::render::svg::Color<'_>>()
        .min_dimensions(240, 240)
        .dark_color(qrcode::render::svg::Color("#000000"))
        .light_color(qrcode::render::svg::Color("#ffffff"))
        .quiet_zone(true)
        .build())
}

/// Largest picture read (a photo of a screen is a few MB).
const MAX_PICTURE: u64 = 20 * 1024 * 1024;

pub fn read_file(path: &Path) -> Result<String, String> {
    let meta = std::fs::metadata(path).map_err(|_| "That picture can't be opened.".to_string())?;
    if meta.len() > MAX_PICTURE {
        return Err("That picture is too big. Use a screenshot of the code.".into());
    }
    let img = image::ImageReader::open(path)
        .and_then(|r| r.with_guessed_format())
        .map_err(|_| "That picture can't be opened.".to_string())?
        .decode()
        .map_err(|_| "Use a PNG or JPEG picture of the code.".to_string())?;
    read_image(img)
}

pub fn read_image(img: image::DynamicImage) -> Result<String, String> {
    let mut prepared = rqrr::PreparedImage::prepare(img.to_luma8());
    for grid in prepared.detect_grids() {
        if let Ok((_, text)) = grid.decode() {
            return Ok(text);
        }
    }
    Err("No QR code found in that picture.".into())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_drawn_code_reads_back() {
        let link = "veasna:card:v2:AAAAexample";
        let code = qrcode::QrCode::new(link.as_bytes()).expect("code");
        let img = code.render::<image::Luma<u8>>().min_dimensions(200, 200).build();
        assert_eq!(read_image(image::DynamicImage::ImageLuma8(img)).expect("read"), link);
        assert!(svg(link).expect("svg").starts_with("<?xml") || svg(link).expect("svg").contains("<svg"));
    }

    #[test]
    fn a_blank_picture_has_no_code() {
        let img = image::DynamicImage::new_luma8(64, 64);
        assert!(read_image(img).is_err());
    }
}
