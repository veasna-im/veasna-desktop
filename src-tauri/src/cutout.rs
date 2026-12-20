//! Cut the subject out of a picture for a sticker, on this computer, with the system's own subject
//! lifting (Apple Vision, macOS 14 and later). Other systems have no cut-out: `available()` is
//! false there and pictures are used as they are.
//!
//! This is the one module that calls the system through `unsafe` (Objective-C and CoreVideo).

/// Whether this computer can cut out subjects.
pub fn available() -> bool {
    imp::available()
}

/// The picture's subject on a clear background, as PNG, cropped to the subject; None when the
/// system finds no subject or can't read the picture (then the whole picture is used).
pub fn cut_out(data: &[u8]) -> Option<Vec<u8>> {
    let upright = upright_png(data)?;
    let rgba = imp::cut_out(&upright)?;
    let mut png = Vec::new();
    rgba.write_to(&mut std::io::Cursor::new(&mut png), image::ImageFormat::Png).ok()?;
    Some(png)
}

/// The picture turned the way its camera tags say, as PNG, so the cut-out keeps that turn after
/// the tags are gone. A GIF gives its first frame, as the sticker maker does.
fn upright_png(data: &[u8]) -> Option<Vec<u8>> {
    use image::ImageDecoder as _;
    let mut decoder = image::ImageReader::new(std::io::Cursor::new(data))
        .with_guessed_format()
        .ok()?
        .into_decoder()
        .ok()?;
    let orientation = decoder.orientation().ok();
    let mut img = image::DynamicImage::from_decoder(decoder).ok()?;
    if let Some(o) = orientation {
        img.apply_orientation(o);
    }
    let mut png = Vec::new();
    img.write_to(&mut std::io::Cursor::new(&mut png), image::ImageFormat::Png).ok()?;
    Some(png)
}

/// Premultiplied BGRA rows (as CoreVideo hands them) to straight RGBA.
#[cfg_attr(not(target_os = "macos"), allow(dead_code))]
fn bgra_premultiplied_to_rgba(rows: &[u8], w: usize, h: usize, row_bytes: usize) -> Option<image::RgbaImage> {
    if w == 0 || h == 0 || row_bytes < w * 4 || rows.len() < row_bytes * (h - 1) + w * 4 {
        return None;
    }
    let mut out = image::RgbaImage::new(u32::try_from(w).ok()?, u32::try_from(h).ok()?);
    for (y, line) in out.rows_mut().enumerate() {
        let src = &rows[y * row_bytes..y * row_bytes + w * 4];
        for (px, s) in line.zip(src.chunks_exact(4)) {
            let a = s[3];
            let straight = |c: u8| {
                if a == 0 {
                    0
                } else {
                    ((u16::from(c) * 255 + u16::from(a) / 2) / u16::from(a)).min(255) as u8
                }
            };
            *px = image::Rgba([straight(s[2]), straight(s[1]), straight(s[0]), a]);
        }
    }
    Some(out)
}

#[cfg(target_os = "macos")]
#[allow(unsafe_code)]
mod imp {
    use objc2::AnyThread as _;
    use objc2::rc::Retained;
    use objc2::runtime::AnyClass;
    use objc2_core_video::{
        CVPixelBufferGetBaseAddress, CVPixelBufferGetBytesPerRow, CVPixelBufferGetHeight,
        CVPixelBufferGetPixelFormatType, CVPixelBufferGetWidth, CVPixelBufferLockBaseAddress,
        CVPixelBufferLockFlags, CVPixelBufferUnlockBaseAddress, kCVPixelFormatType_32BGRA, kCVReturnSuccess,
    };
    use objc2_foundation::{NSArray, NSData, NSDictionary};
    use objc2_vision::{VNGenerateForegroundInstanceMaskRequest, VNImageRequestHandler, VNRequest};

    /// The request class exists only on macOS 14 and later; calling it on an older system would stop the app.
    pub fn available() -> bool {
        AnyClass::get(c"VNGenerateForegroundInstanceMaskRequest").is_some()
    }

    pub fn cut_out(png: &[u8]) -> Option<image::RgbaImage> {
        if !available() {
            return None;
        }
        objc2::rc::autoreleasepool(|_| {
            let data = NSData::with_bytes(png);
            let handler = VNImageRequestHandler::initWithData_options(
                VNImageRequestHandler::alloc(),
                &data,
                &NSDictionary::new(),
            );
            // SAFETY: the class exists (checked above); `new` has no preconditions.
            let request = unsafe { VNGenerateForegroundInstanceMaskRequest::new() };
            let as_request: Retained<VNRequest> = Retained::into_super(Retained::into_super(request.clone()));
            handler.performRequests_error(&NSArray::from_retained_slice(&[as_request])).ok()?;
            // SAFETY: read after the request ran, on this thread.
            let results = unsafe { request.results() }?;
            let observation = results.firstObject()?;
            // SAFETY: a plain getter on a finished observation.
            let instances = unsafe { observation.allInstances() };
            if instances.count() == 0 {
                return None;
            }
            // SAFETY: the instances and the handler are the ones this observation came from.
            let buffer = unsafe {
                observation.generateMaskedImageOfInstances_fromRequestHandler_croppedToInstancesExtent_error(
                    &instances, &handler, true,
                )
            }
            .ok()?;
            if CVPixelBufferGetPixelFormatType(&buffer) != kCVPixelFormatType_32BGRA {
                return None;
            }
            // SAFETY: locked read-only, read only within height × bytes-per-row, then unlocked.
            unsafe {
                if CVPixelBufferLockBaseAddress(&buffer, CVPixelBufferLockFlags::ReadOnly) != kCVReturnSuccess
                {
                    return None;
                }
                let (w, h, row) = (
                    CVPixelBufferGetWidth(&buffer),
                    CVPixelBufferGetHeight(&buffer),
                    CVPixelBufferGetBytesPerRow(&buffer),
                );
                let base = CVPixelBufferGetBaseAddress(&buffer).cast::<u8>();
                let out = if base.is_null() {
                    None
                } else {
                    super::bgra_premultiplied_to_rgba(std::slice::from_raw_parts(base, row * h), w, h, row)
                };
                CVPixelBufferUnlockBaseAddress(&buffer, CVPixelBufferLockFlags::ReadOnly);
                out
            }
        })
    }
}

#[cfg(not(target_os = "macos"))]
mod imp {
    pub fn available() -> bool {
        false
    }

    pub fn cut_out(_png: &[u8]) -> Option<image::RgbaImage> {
        None
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn premultiplied_bgra_becomes_straight_rgba() {
        // One row of two pixels, padded to 12 bytes: opaque red, then half-clear premultiplied blue.
        let rows = [0, 0, 255, 255, 128, 0, 0, 128, 9, 9, 9, 9];
        let img = bgra_premultiplied_to_rgba(&rows, 2, 1, 12).expect("image");
        assert_eq!(img.get_pixel(0, 0).0, [255, 0, 0, 255]);
        assert_eq!(img.get_pixel(1, 0).0, [0, 0, 255, 128]);
        assert!(bgra_premultiplied_to_rgba(&rows, 4, 1, 12).is_none());
    }

    #[test]
    fn nothing_to_cut_from_a_plain_picture() {
        let mut png = Vec::new();
        image::RgbaImage::from_pixel(64, 64, image::Rgba([200, 200, 200, 255]))
            .write_to(&mut std::io::Cursor::new(&mut png), image::ImageFormat::Png)
            .expect("png");
        assert!(cut_out(&png).is_none());
        assert!(cut_out(b"not a picture").is_none());
    }

    /// Lifts the parrot out of the system's own account picture, where there is one.
    #[cfg(target_os = "macos")]
    #[test]
    fn cuts_out_a_subject_on_this_mac() {
        let Ok(heic) = std::fs::read("/Library/User Pictures/Animals/Parrot.heic") else { return };
        if !available() {
            return;
        }
        let rgba = imp::cut_out(&heic).expect("a subject");
        assert!(rgba.pixels().any(|p| p.0[3] == 0), "some background is clear");
        assert!(rgba.pixels().any(|p| p.0[3] == 255), "the subject stays");
    }
}
