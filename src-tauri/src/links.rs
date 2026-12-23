//! Safe external URL opening and privacy-first link previews.
//!
//! Links are only opened in the system browser after an explicit user click (AGENTS.md §5).
//! A preview loads by itself only for a site on the built-in list ([`SITES`]); every other link
//! waits until the person presses Preview, so a contact can't learn that the link was opened.
//! Every request, each redirect included, goes to a public address only (no SSRF), and an
//! automatic one stays on the list.

use base64::Engine as _;
use base64::engine::general_purpose::STANDARD as BASE64;
use image::ImageEncoder as _;
use serde::Serialize;
use std::net::IpAddr;
use std::time::Duration;
use url::Url;

/// A page is read up to its `</head>`, at most this much. YouTube pages are about 1.5 MB with
/// their title and picture tags some 840 KB in, so the old 256 KiB found none of them.
const MAX_HTML_BYTES: usize = 2 * 1024 * 1024;
const MAX_JSON_BYTES: usize = 64 * 1024;
const MAX_IMAGE_BYTES: usize = 256 * 1024;
/// The longest side of a thumbnail, in pixels.
const THUMB_SIDE: u32 = 640;
const PREVIEW_TIMEOUT: Duration = Duration::from_secs(5);
const MAX_REDIRECTS: usize = 3;
const USER_AGENT: &str = "VeasnaLite/0.1 (LinkPreview)";

/// What a link's card shows.
#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
pub struct LinkPreview {
    pub url: String,
    pub domain: String,
    pub title: String,
    pub description: String,
    pub site_name: String,
    /// A small JPEG as a `data:` URL, when the site offers a picture.
    pub image: Option<String>,
    /// A video page: the card shows a play button.
    pub video: bool,
}

/// Parses and validates that `raw` is a safe `http://` or `https://` URL.
pub fn parse_safe_url(raw: &str) -> Result<Url, String> {
    let trimmed = raw.trim();
    if trimmed.is_empty() || trimmed.chars().any(|c| c.is_control()) {
        return Err("That link is not valid.".into());
    }
    let parsed = Url::parse(trimmed).map_err(|_| "That link is not valid.".to_string())?;
    match parsed.scheme() {
        "http" | "https" => {}
        _ => return Err("Only web links (http or https) can be opened.".into()),
    }
    if parsed.host_str().is_none() {
        return Err("That link has no web address.".into());
    }
    Ok(parsed)
}

/// Opens a validated `http://` or `https://` URL in the OS default browser.
pub fn open_external(raw: &str) -> Result<(), String> {
    let url = parse_safe_url(raw)?;
    let s = url.as_str();
    #[cfg(target_os = "macos")]
    let status = std::process::Command::new("open").arg(s).status();
    #[cfg(target_os = "windows")]
    let status = std::process::Command::new("rundll32").args(["url.dll,FileProtocolHandler", s]).status();
    #[cfg(all(unix, not(target_os = "macos")))]
    let status = std::process::Command::new("xdg-open").arg(s).status();

    match status {
        Ok(st) if st.success() => Ok(()),
        _ => Err("Could not open that link in your browser.".into()),
    }
}

fn is_public_ip(ip: IpAddr) -> bool {
    match ip {
        IpAddr::V4(v4) => {
            !v4.is_private()
                && !v4.is_loopback()
                && !v4.is_link_local()
                && !v4.is_broadcast()
                && !v4.is_multicast()
                && !v4.is_unspecified()
                && !(v4.octets()[0] == 100 && (v4.octets()[1] & 0b1100_0000) == 64) // CGNAT 100.64.0.0/10
        }
        IpAddr::V6(v6) => {
            !v6.is_loopback()
                && !v6.is_multicast()
                && !v6.is_unspecified()
                && (v6.segments()[0] & 0xfe00) != 0xfc00 // unique local fc00::/7
                && (v6.segments()[0] & 0xffc0) != 0xfe80 // link-local fe80::/10
        }
    }
}

// ── Sites whose previews load without a click ───────────────────────────────────────────────

/// How a site's hosts are matched. `Under` also takes its subdomains (`en.wikipedia.org`), which
/// only that site can own. Nothing here is a "contains" match.
enum Hosts {
    /// Hosts separated by spaces.
    Only(&'static str),
    Under(&'static str),
}

impl Hosts {
    fn has(&self, host: &str) -> bool {
        match self {
            Hosts::Only(list) => list.split(' ').any(|known| known == host),
            Hosts::Under(base) => {
                host == *base || host.strip_suffix(base).is_some_and(|rest| rest.ends_with('.'))
            }
        }
    }
}

/// Which pages of a site load by themselves.
enum Pages {
    Any,
    /// Only paths that start with one of these, at a `/` boundary.
    Only(&'static [&'static str]),
}

/// Where the title and the picture come from.
enum Source {
    /// The page's own HTML.
    Page,
    /// YouTube's oEmbed endpoint (oembed.com), which answers without the page's consent redirect.
    OEmbed,
}

struct Site {
    name: &'static str,
    hosts: Hosts,
    pages: Pages,
    /// Pages that send people on to other sites (`youtube.com/redirect?q=`): never automatic.
    never: &'static [&'static str],
    /// The site's own picture hosts. A picture from anywhere else is not loaded automatically.
    picture_hosts: &'static [Hosts],
    source: Source,
    video: bool,
}

/// The list, in code so that nobody can change it from outside. Hosts that serve people's own
/// content (`*.github.io`, `*.blogspot.com`, `sites.google.com`, cloud buckets) are left out on
/// purpose: there the "site" is the sender.
const SITES: &[Site] = &[
    Site {
        name: "YouTube",
        hosts: Hosts::Only(
            "youtube.com www.youtube.com m.youtube.com music.youtube.com youtu.be www.youtube-nocookie.com",
        ),
        pages: Pages::Any,
        never: &["/redirect"],
        picture_hosts: &[Hosts::Only("i.ytimg.com img.youtube.com")],
        source: Source::OEmbed,
        video: true,
    },
    Site {
        name: "X",
        hosts: Hosts::Only("x.com www.x.com mobile.x.com twitter.com www.twitter.com mobile.twitter.com"),
        pages: Pages::Any,
        never: &[],
        picture_hosts: &[Hosts::Only("pbs.twimg.com")],
        source: Source::Page,
        video: false,
    },
    Site {
        name: "Facebook",
        hosts: Hosts::Only("facebook.com www.facebook.com m.facebook.com"),
        pages: Pages::Any,
        never: &[],
        picture_hosts: &[Hosts::Under("fbcdn.net")],
        source: Source::Page,
        video: false,
    },
    Site {
        name: "Instagram",
        hosts: Hosts::Only("instagram.com www.instagram.com"),
        pages: Pages::Any,
        never: &[],
        picture_hosts: &[Hosts::Under("cdninstagram.com"), Hosts::Under("fbcdn.net")],
        source: Source::Page,
        video: false,
    },
    Site {
        name: "TikTok",
        hosts: Hosts::Only("tiktok.com www.tiktok.com m.tiktok.com"),
        pages: Pages::Any,
        never: &[],
        picture_hosts: &[Hosts::Under("tiktokcdn.com")],
        source: Source::Page,
        video: true,
    },
    Site {
        name: "Wikipedia",
        hosts: Hosts::Under("wikipedia.org"),
        pages: Pages::Any,
        never: &[],
        picture_hosts: &[Hosts::Only("thumb.wikimedia.org upload.wikimedia.org")],
        source: Source::Page,
        video: false,
    },
    Site {
        name: "GitHub",
        hosts: Hosts::Only("github.com gist.github.com"),
        pages: Pages::Any,
        never: &[],
        picture_hosts: &[Hosts::Only(
            "opengraph.githubassets.com repository-images.githubusercontent.com avatars.githubusercontent.com",
        )],
        source: Source::Page,
        video: false,
    },
    Site {
        name: "Google",
        hosts: Hosts::Only("google.com www.google.com"),
        pages: Pages::Only(&["/search", "/maps"]),
        never: &["/url"],
        picture_hosts: &[],
        source: Source::Page,
        video: false,
    },
    // Chosen by the maintainer. Whoever runs a trusted site sees the address of each computer
    // that loads a preview, so Settings names these two.
    Site {
        name: "inmean.org",
        hosts: Hosts::Under("inmean.org"),
        pages: Pages::Any,
        never: &[],
        picture_hosts: &[Hosts::Under("inmean.org")],
        source: Source::Page,
        video: false,
    },
    Site {
        name: "khs.biz",
        hosts: Hosts::Under("khs.biz"),
        pages: Pages::Any,
        never: &[],
        picture_hosts: &[Hosts::Under("khs.biz")],
        source: Source::Page,
        video: false,
    },
];

fn under(path: &str, prefix: &str) -> bool {
    path == prefix || path.strip_prefix(prefix).is_some_and(|rest| rest.starts_with('/'))
}

/// The site whose preview may load without a click, when `url` is one of its pages over HTTPS.
fn automatic_site(url: &Url) -> Option<&'static Site> {
    if url.scheme() != "https"
        || url.port().is_some()
        || !url.username().is_empty()
        || url.password().is_some()
    {
        return None;
    }
    let host = url.host_str()?;
    let path = url.path();
    SITES.iter().find(|site| {
        site.hosts.has(host)
            && !site.never.iter().any(|p| under(path, p))
            && match site.pages {
                Pages::Any => true,
                Pages::Only(list) => list.iter().any(|p| under(path, p)),
            }
    })
}

/// Where a request may go.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
enum Rule {
    /// The person pressed Preview: any public web address.
    Clicked,
    /// Nobody pressed anything: only pages of [`SITES`].
    Automatic,
}

/// Whether a request may go to `to` under `rule`. Anything that isn't a web address is refused.
fn may_request(rule: Rule, to: &Url) -> bool {
    let is_web = matches!(to.scheme(), "http" | "https") && to.host_str().is_some();
    match rule {
        Rule::Clicked => is_web,
        Rule::Automatic => is_web && automatic_site(to).is_some(),
    }
}

/// Whether `image_url` may be asked for a preview's picture.
fn picture_allowed(rule: Rule, site: Option<&Site>, image_url: &Url) -> bool {
    if image_url.scheme() != "https" {
        return false;
    }
    match rule {
        Rule::Clicked => true,
        Rule::Automatic => {
            let Some(host) = image_url.host_str() else { return false };
            site.is_some_and(|site| site.picture_hosts.iter().any(|hosts| hosts.has(host)))
        }
    }
}

#[derive(Debug, PartialEq, Eq)]
enum Step {
    /// The response is the page (or picture): use it.
    Done,
    /// Go on to this address.
    Follow(Url),
}

/// What to do with a response: use it, or follow its `Location` when the rule allows that.
fn redirect_step(rule: Rule, current: &Url, status: u16, location: Option<&str>) -> Result<Step, String> {
    if !(300..400).contains(&status) {
        return Ok(Step::Done);
    }
    let Some(location) = location else {
        return Err("That website did not return a preview.".into());
    };
    let next =
        current.join(location).map_err(|_| "That website sent us to a link that isn't valid.".to_string())?;
    if !may_request(rule, &next) {
        return Err("That website sends this link on to another site, so no preview was loaded.".into());
    }
    Ok(Step::Follow(next))
}

/// Refuses names that resolve to private, loopback or link-local addresses, so a link can't make
/// this app talk to the local network. Called before every request, redirects included.
async fn require_public(url: &Url) -> Result<(), String> {
    let host = url.host_str().ok_or_else(|| "That link has no web address.".to_string())?;
    let port = url.port_or_known_default().unwrap_or(443);
    let addrs = tokio::net::lookup_host((host, port))
        .await
        .map_err(|_| "Could not reach that website.".to_string())?;
    let mut found_public = false;
    for addr in addrs {
        if !is_public_ip(addr.ip()) {
            return Err("Previews are not loaded for local or private network addresses.".into());
        }
        found_public = true;
    }
    if !found_public {
        return Err("Could not reach that website.".into());
    }
    Ok(())
}

fn client() -> Result<reqwest::Client, String> {
    // reqwest here is compiled without a crypto provider of its own, and nothing else in the app
    // installs one for the whole process: built plain, it panics. So it gets the app's TLS.
    let tls = iroh::tls::CaTlsConfig::embedded()
        .client_config(iroh::tls::default_provider())
        .map_err(|_| "Could not start the preview request.".to_string())?;
    reqwest::Client::builder()
        .tls_backend_preconfigured(tls)
        .timeout(PREVIEW_TIMEOUT)
        // Redirects are followed one at a time, each checked first.
        .redirect(reqwest::redirect::Policy::none())
        .user_agent(USER_AGENT)
        .build()
        .map_err(|_| "Could not start the preview request.".to_string())
}

/// GET `url`, following at most [`MAX_REDIRECTS`] redirects that [`may_request`] accepts.
async fn get(
    client: &reqwest::Client,
    url: &Url,
    rule: Rule,
    accept: &str,
) -> Result<reqwest::Response, String> {
    let mut current = url.clone();
    for _ in 0..=MAX_REDIRECTS {
        require_public(&current).await?;
        let resp = client
            .get(current.clone())
            .header("Accept", accept)
            .send()
            .await
            .map_err(|_| "Could not load a preview for that link.".to_string())?;
        let location =
            resp.headers().get(reqwest::header::LOCATION).and_then(|v| v.to_str().ok()).map(str::to_owned);
        match redirect_step(rule, &current, resp.status().as_u16(), location.as_deref())? {
            Step::Done => return Ok(resp),
            Step::Follow(next) => current = next,
        }
    }
    Err("That link redirects too many times.".into())
}

/// Reads at most `max` bytes of a response body.
async fn read_capped(resp: &mut reqwest::Response, max: usize, what: &str) -> Result<Vec<u8>, String> {
    let mut buf = Vec::new();
    while let Some(chunk) = resp.chunk().await.map_err(|_| format!("Could not read {what}."))? {
        let take = (max - buf.len()).min(chunk.len());
        buf.extend_from_slice(&chunk[..take]);
        if buf.len() >= max {
            break;
        }
    }
    Ok(buf)
}

/// Reads a page up to its `</head>` (all the card needs), at most `max` bytes.
async fn read_head(resp: &mut reqwest::Response, max: usize) -> Result<Vec<u8>, String> {
    let mut buf = Vec::new();
    while let Some(chunk) = resp.chunk().await.map_err(|_| "Could not read that web page.".to_string())? {
        let from = buf.len().saturating_sub(7);
        let take = (max - buf.len()).min(chunk.len());
        buf.extend_from_slice(&chunk[..take]);
        if has_head_end(&buf[from..]) || buf.len() >= max {
            break;
        }
    }
    Ok(buf)
}

fn has_head_end(bytes: &[u8]) -> bool {
    bytes.windows(7).any(|w| w.eq_ignore_ascii_case(b"</head>"))
}

fn content_type(resp: &reqwest::Response) -> String {
    resp.headers()
        .get(reqwest::header::CONTENT_TYPE)
        .and_then(|v| v.to_str().ok())
        .unwrap_or("")
        .to_ascii_lowercase()
}

/// Fetches what a link's card shows.
///
/// With `automatic`, nothing is sent anywhere unless `raw` is a page of a site on the built-in
/// list, and `Ok(None)` means "wait for Preview". That is also the answer when such a site
/// doesn't answer, so an automatic load never shows an error.
pub async fn fetch_preview(raw: &str, automatic: bool) -> Result<Option<LinkPreview>, String> {
    let url = parse_safe_url(raw)?;
    if !automatic {
        // Preview pressed on a YouTube link (automatic previews off): YouTube's oEmbed answers
        // with the title and thumbnail, where its page may be a consent form.
        if let Some(site) = automatic_site(&url).filter(|site| matches!(site.source, Source::OEmbed)) {
            return oembed_preview(&client()?, &url, site).await.map(Some);
        }
        return page_preview(&url, Rule::Clicked, None).await.map(Some);
    }
    let Some(site) = automatic_site(&url) else {
        return Ok(None);
    };
    let client = client()?;
    let preview = match site.source {
        Source::OEmbed => oembed_preview(&client, &url, site).await,
        Source::Page => page_preview_with(&client, &url, Rule::Automatic, Some(site)).await,
    };
    Ok(preview.ok())
}

async fn page_preview(url: &Url, rule: Rule, site: Option<&Site>) -> Result<LinkPreview, String> {
    page_preview_with(&client()?, url, rule, site).await
}

async fn page_preview_with(
    client: &reqwest::Client,
    url: &Url,
    rule: Rule,
    site: Option<&Site>,
) -> Result<LinkPreview, String> {
    let mut resp = get(client, url, rule, "text/html,application/xhtml+xml;q=0.9,*/*;q=0.1").await?;

    if !resp.status().is_success() {
        return Err("That website did not return a preview.".into());
    }
    let kind = content_type(&resp);
    if !kind.is_empty() && !kind.contains("html") && !kind.contains("xml") {
        return Err("That link is not a web page.".into());
    }
    let page_url = resp.url().clone();
    let buf = read_head(&mut resp, MAX_HTML_BYTES).await?;

    let html = String::from_utf8_lossy(&buf);
    let host = page_url.host_str().unwrap_or_default();
    let mut preview = parse_html_meta(&html, url.as_str(), host);
    if preview.site_name.is_empty()
        && let Some(site) = site
    {
        preview.site_name = site.name.into();
    }
    let (image, video_page) = page_details(&html, &page_url);
    preview.video = site.is_some_and(|site| site.video) || video_page;
    if let Some(image_url) = image.filter(|image| picture_allowed(rule, site, image)) {
        preview.image = picture(client, rule, &image_url).await;
    }
    Ok(preview)
}

/// The picture the page names (`og:image`), resolved against where the page ended up, and
/// whether it calls itself a video (`og:type`).
fn page_details(html: &str, page_url: &Url) -> (Option<Url>, bool) {
    let picture = meta_content(html, "og:image")
        .or_else(|| meta_content(html, "twitter:image"))
        .and_then(|src| page_url.join(&src).ok());
    let video_page = meta_content(html, "og:type").is_some_and(|kind| kind.starts_with("video"));
    (picture, video_page)
}

/// YouTube: the title, the channel and the picture from its oEmbed endpoint.
async fn oembed_preview(client: &reqwest::Client, url: &Url, site: &Site) -> Result<LinkPreview, String> {
    let mut ask = Url::parse("https://www.youtube.com/oembed")
        .map_err(|_| "Could not start the preview request.".to_string())?;
    ask.query_pairs_mut().append_pair("url", url.as_str()).append_pair("format", "json");
    let mut resp = get(client, &ask, Rule::Automatic, "application/json").await?;
    if !resp.status().is_success() {
        return Err("That website did not return a preview.".into());
    }
    let body = read_capped(&mut resp, MAX_JSON_BYTES, "that website's answer").await?;
    let (title, author, thumbnail) = parse_oembed(&body)?;
    let mut preview = LinkPreview {
        url: url.to_string(),
        domain: url.host_str().unwrap_or_default().to_string(),
        title,
        description: author,
        site_name: site.name.into(),
        image: None,
        video: true,
    };
    if let Some(image_url) =
        thumbnail.filter(|thumbnail| picture_allowed(Rule::Automatic, Some(site), thumbnail))
    {
        preview.image = picture(client, Rule::Automatic, &image_url).await;
    }
    Ok(preview)
}

/// `(title, author, thumbnail address)` from an oEmbed answer.
fn parse_oembed(body: &[u8]) -> Result<(String, String, Option<Url>), String> {
    let bad = || "That website did not return a preview.".to_string();
    let json: serde_json::Value = serde_json::from_slice(body).map_err(|_| bad())?;
    let text = |key: &str| {
        json.get(key)
            .and_then(|value| value.as_str())
            .map(|value| clip(&decode_entities(value), 200))
            .unwrap_or_default()
    };
    let title = text("title");
    if title.is_empty() {
        return Err(bad());
    }
    let thumbnail =
        json.get("thumbnail_url").and_then(|value| value.as_str()).and_then(|value| Url::parse(value).ok());
    Ok((title, text("author_name"), thumbnail))
}

/// A preview's picture, shrunk to a small JPEG data URL. `None` when it isn't a picture, is too
/// big, or doesn't arrive in time; the card then shows text only.
async fn picture(client: &reqwest::Client, rule: Rule, image_url: &Url) -> Option<String> {
    let mut resp = get(client, image_url, rule, "image/*").await.ok()?;
    if !resp.status().is_success() || !content_type(&resp).starts_with("image/") {
        return None;
    }
    let bytes = read_capped(&mut resp, MAX_IMAGE_BYTES, "that picture").await.ok()?;
    if bytes.len() >= MAX_IMAGE_BYTES {
        return None;
    }
    thumbnail(&bytes)
}

/// Shrinks a picture to a JPEG of at most [`THUMB_SIDE`] on its longest side, as a data URL.
fn thumbnail(bytes: &[u8]) -> Option<String> {
    let mut reader = image::ImageReader::new(std::io::Cursor::new(bytes)).with_guessed_format().ok()?;
    // A picture is never bigger than this, whatever its header says, so it can't use all memory.
    let mut limits = image::Limits::default();
    limits.max_image_width = Some(8192);
    limits.max_image_height = Some(8192);
    limits.max_alloc = Some(256 * 1024 * 1024);
    reader.limits(limits);
    let image = reader.decode().ok()?;
    // `thumbnail` would also enlarge a small picture, so only a big one is shrunk.
    let small = if image.width() > THUMB_SIDE || image.height() > THUMB_SIDE {
        image.thumbnail(THUMB_SIDE, THUMB_SIDE)
    } else {
        image
    }
    .to_rgb8();
    let mut jpeg = Vec::new();
    image::codecs::jpeg::JpegEncoder::new_with_quality(&mut jpeg, 80)
        .write_image(small.as_raw(), small.width(), small.height(), image::ExtendedColorType::Rgb8)
        .ok()?;
    Some(format!("data:image/jpeg;base64,{}", BASE64.encode(jpeg)))
}

/// Extracts `<title>`, `og:title`, `og:description`, `description`, and `og:site_name` from HTML.
pub fn parse_html_meta(html: &str, url: &str, domain: &str) -> LinkPreview {
    let og_title = meta_content(html, "og:title").or_else(|| meta_content(html, "twitter:title"));
    let html_title = tag_text(html, "title");
    let description = meta_content(html, "og:description")
        .or_else(|| meta_content(html, "twitter:description"))
        .or_else(|| meta_content(html, "description"))
        .unwrap_or_default();
    let site_name = meta_content(html, "og:site_name").unwrap_or_default();

    LinkPreview {
        url: url.to_string(),
        domain: domain.to_string(),
        title: clip(&decode_entities(&og_title.or(html_title).unwrap_or_default()), 160),
        description: clip(&decode_entities(&description), 240),
        site_name: clip(&decode_entities(&site_name), 80),
        image: None,
        video: false,
    }
}

fn tag_text(html: &str, tag: &str) -> Option<String> {
    let lower = html.to_ascii_lowercase();
    let open = format!("<{tag}");
    let start = lower.find(&open)?;
    let after_open = html[start..].find('>')? + start + 1;
    let close = format!("</{tag}>");
    let end = lower[after_open..].find(&close)? + after_open;
    let text = html[after_open..end].trim();
    (!text.is_empty()).then(|| collapse_ws(text))
}

fn meta_content(html: &str, key: &str) -> Option<String> {
    let lower = html.to_ascii_lowercase();
    let target = key.to_ascii_lowercase();
    let mut pos = 0;
    while let Some(rel) = lower[pos..].find("<meta") {
        let start = pos + rel;
        let Some(end_rel) = lower[start..].find('>') else { break };
        let tag = &html[start..=start + end_rel];
        let tag_lower = &lower[start..=start + end_rel];
        let prop = attr_value(tag, tag_lower, "property").or_else(|| attr_value(tag, tag_lower, "name"));
        if prop.as_deref().is_some_and(|p| p.eq_ignore_ascii_case(&target))
            && let Some(val) = attr_value(tag, tag_lower, "content")
        {
            let cleaned = collapse_ws(&val);
            if !cleaned.is_empty() {
                return Some(cleaned);
            }
        }
        pos = start + end_rel + 1;
    }
    None
}

fn attr_value(tag: &str, tag_lower: &str, name: &str) -> Option<String> {
    let pat = format!("{name}=");
    let mut i = 0;
    while let Some(rel) = tag_lower[i..].find(&pat) {
        let pos = i + rel;
        // Ensure attribute name is preceded by whitespace.
        if pos > 0 && !tag_lower.as_bytes()[pos - 1].is_ascii_whitespace() {
            i = pos + pat.len();
            continue;
        }
        let rest = &tag[pos + pat.len()..];
        let bytes = rest.as_bytes();
        if let Some(&q @ (b'"' | b'\'')) = bytes.first() {
            if let Some(end) = rest[1..].find(q as char) {
                return Some(rest[1..1 + end].to_string());
            }
        } else {
            let end = rest.find(|c: char| c.is_whitespace() || c == '>').unwrap_or(rest.len());
            return Some(rest[..end].to_string());
        }
        break;
    }
    None
}

fn collapse_ws(s: &str) -> String {
    s.split_whitespace().collect::<Vec<_>>().join(" ")
}

fn clip(s: &str, max: usize) -> String {
    let mut out: String = s.chars().take(max).collect();
    if s.chars().count() > max {
        out.push('…');
    }
    out
}

fn decode_entities(s: &str) -> String {
    s.replace("&amp;", "&")
        .replace("&lt;", "<")
        .replace("&gt;", ">")
        .replace("&quot;", "\"")
        .replace("&#39;", "'")
        .replace("&apos;", "'")
        .replace("&nbsp;", " ")
}

#[cfg(test)]
mod tests {
    use super::*;

    fn url(raw: &str) -> Url {
        Url::parse(raw).expect("a valid URL for the test")
    }

    fn automatic(raw: &str) -> Option<&'static str> {
        automatic_site(&url(raw)).map(|site| site.name)
    }

    #[test]
    fn validates_only_http_and_https_urls() {
        assert!(parse_safe_url("https://example.org/hello").is_ok());
        assert!(parse_safe_url("http://example.org").is_ok());
        assert!(parse_safe_url("javascript:alert(1)").is_err());
        assert!(parse_safe_url("file:///etc/passwd").is_err());
        assert!(parse_safe_url("https://example.org/\nfoo").is_err());
    }

    #[test]
    fn extracts_og_and_title_metadata() {
        let html = r#"
            <html><head>
              <title>Fallback &amp; Title</title>
              <meta property="og:title" content="Veasna &quot;Lite&quot;">
              <meta name="description" content="Private   serverless   messenger">
              <meta property="og:site_name" content="Veasna">
            </head></html>
        "#;
        let p = parse_html_meta(html, "https://veasna.im", "veasna.im");
        assert_eq!(p.title, "Veasna \"Lite\"");
        assert_eq!(p.description, "Private serverless messenger");
        assert_eq!(p.site_name, "Veasna");
    }

    #[test]
    fn blocks_private_and_loopback_ips() {
        use std::net::{Ipv4Addr, Ipv6Addr};
        assert!(!is_public_ip(IpAddr::V4(Ipv4Addr::LOCALHOST)));
        assert!(!is_public_ip(IpAddr::V4(Ipv4Addr::new(192, 168, 1, 1))));
        assert!(!is_public_ip(IpAddr::V4(Ipv4Addr::new(10, 0, 0, 1))));
        assert!(!is_public_ip(IpAddr::V6(Ipv6Addr::LOCALHOST)));
        assert!(is_public_ip(IpAddr::V4(Ipv4Addr::new(93, 184, 216, 34))));
    }

    #[test]
    fn well_known_sites_match_their_exact_hosts() {
        assert_eq!(automatic("https://youtu.be/dQw4w9WgXcQ"), Some("YouTube"));
        assert_eq!(automatic("https://youtube.com/watch?v=dQw4w9WgXcQ"), Some("YouTube"));
        assert_eq!(automatic("https://m.youtube.com/shorts/dQw4w9WgXcQ"), Some("YouTube"));
        assert_eq!(automatic("https://x.com/veasna_im/status/1"), Some("X"));
        assert_eq!(automatic("https://twitter.com/veasna_im/status/1"), Some("X"));
        assert_eq!(automatic("https://www.facebook.com/veasna.im"), Some("Facebook"));
        assert_eq!(automatic("https://www.instagram.com/p/C1/"), Some("Instagram"));
        assert_eq!(automatic("https://www.tiktok.com/@veasna/video/1"), Some("TikTok"));
        assert_eq!(automatic("https://en.wikipedia.org/wiki/Cambodia"), Some("Wikipedia"));
        assert_eq!(automatic("https://km.m.wikipedia.org/wiki/ភ្នំពេញ"), Some("Wikipedia"));
        assert_eq!(automatic("https://github.com/veasna-im/veasna-core"), Some("GitHub"));
        assert_eq!(automatic("https://www.google.com/search?q=phnom+penh"), Some("Google"));
        assert_eq!(automatic("https://www.google.com/maps/place/Royal+Palace"), Some("Google"));
        assert_eq!(automatic("https://inmean.org/"), Some("inmean.org"));
        assert_eq!(automatic("https://www.inmean.org/a"), Some("inmean.org"));
        assert_eq!(automatic("https://a.b.inmean.org/c"), Some("inmean.org"));
        assert_eq!(automatic("https://khs.biz/"), Some("khs.biz"));
        assert_eq!(automatic("https://im.khs.biz/download"), Some("khs.biz"));
        // A capital letter in the host is the same host.
        assert_eq!(automatic("https://WWW.YOUTUBE.COM/watch?v=dQw4w9WgXcQ"), Some("YouTube"));
    }

    #[test]
    fn everything_else_waits_for_preview() {
        for raw in [
            "https://example.org/",
            "https://veasna.im/",
            // Look-alikes.
            "https://notyoutube.com/watch?v=abc",
            "https://youtube.com.evil.example/watch?v=abc",
            "https://evil-youtube.com/",
            "https://evil.example/www.youtube.com/watch?v=abc",
            "https://www.youtube.com@evil.example/watch?v=abc",
            "https://wikipedia.org.evil.example/wiki/A",
            "https://notwikipedia.org/wiki/A",
            "https://evilkhs.biz/",
            "https://khs.biz.evil.org/",
            "https://evilinmean.org/",
            "https://inmean.org.evil.org/",
            "https://evilgithub.com/a/b",
            "https://github.com.evil.org/a/b",
            // Hosts that serve people's own content: there the "site" is the sender.
            "https://veasna-im.github.io/",
            "https://someone.blogspot.com/",
            "https://sites.google.com/site/someone/",
            "https://docs.google.com/document/d/1/edit",
            "https://storage.googleapis.com/someone/x.html",
            "https://someone.s3.amazonaws.com/index.html",
            "https://gist.githubusercontent.com/u/abc",
            // Not HTTPS, or an odd port, or a user name in front of the host.
            "http://youtu.be/dQw4w9WgXcQ",
            "https://www.youtube.com:8443/watch?v=abc",
            "https://user@www.youtube.com/watch?v=abc",
            "https://www.youtube.com./watch?v=abc",
            // Not search or Maps.
            "https://www.google.com/",
            "https://www.google.com/url?q=https://evil.example",
            "https://www.google.com/amp/s/evil.example/",
        ] {
            assert_eq!(automatic(raw), None, "{raw}");
        }
    }

    #[test]
    fn open_redirect_pages_never_load_by_themselves() {
        // These pages only send people on to the address in the query.
        assert_eq!(automatic("https://www.youtube.com/redirect?q=https://evil.example"), None);
        assert_eq!(automatic("https://youtube.com/redirect?event=stream&v=abc"), None);
        assert_eq!(automatic("https://www.google.com/url?q=https://evil.example&sa=U"), None);
        assert_eq!(automatic("https://www.google.com/url/abc"), None);
        // A path that merely starts the same way is still a page of the site.
        assert_eq!(automatic("https://github.com/veasna-im/veasna-core/redirect"), Some("GitHub"));
    }

    #[test]
    fn redirects_off_the_list_are_refused() {
        // `youtube.com/redirect?q=` answers 302 with the address in `q`.
        let page = url("https://www.youtube.com/redirect?q=https%3A%2F%2Fevil.example%2Fx");
        let target = page
            .query_pairs()
            .find(|(key, _)| key == "q")
            .map(|(_, value)| value.into_owned())
            .expect("the page carries a q= target");
        let refused = redirect_step(Rule::Automatic, &page, 302, Some(&target));
        assert_eq!(
            refused,
            Err("That website sends this link on to another site, so no preview was loaded.".into())
        );

        // The same from `google.com/url?q=`.
        let page = url("https://www.google.com/url?q=http%3A%2F%2F192.168.1.1%2Fadmin");
        let target = page
            .query_pairs()
            .find(|(key, _)| key == "q")
            .map(|(_, value)| value.into_owned())
            .expect("the page carries a q= target");
        assert!(redirect_step(Rule::Automatic, &page, 302, Some(&target)).is_err());

        // A site sending us to its own pages is followed, relative or absolute.
        let page = url("https://en.wikipedia.org/wiki/Cambodia");
        assert_eq!(
            redirect_step(Rule::Automatic, &page, 301, Some("/wiki/Kingdom_of_Cambodia")),
            Ok(Step::Follow(url("https://en.wikipedia.org/wiki/Kingdom_of_Cambodia")))
        );
        assert_eq!(
            redirect_step(
                Rule::Automatic,
                &url("https://youtu.be/dQw4w9WgXcQ"),
                303,
                Some("https://www.youtube.com/watch?v=dQw4w9WgXcQ")
            ),
            Ok(Step::Follow(url("https://www.youtube.com/watch?v=dQw4w9WgXcQ")))
        );
        // The page itself: nothing to follow.
        assert_eq!(redirect_step(Rule::Automatic, &page, 200, None), Ok(Step::Done));
        assert_eq!(redirect_step(Rule::Clicked, &page, 404, None), Ok(Step::Done));
        // A redirect with no address is not a preview.
        assert!(redirect_step(Rule::Clicked, &page, 302, None).is_err());
    }

    #[test]
    fn pressed_previews_follow_web_links_only() {
        let page = url("https://example.org/page");
        assert_eq!(
            redirect_step(Rule::Clicked, &page, 302, Some("http://other.example/next")),
            Ok(Step::Follow(url("http://other.example/next")))
        );
        assert_eq!(
            redirect_step(Rule::Clicked, &page, 307, Some("/next?page=2")),
            Ok(Step::Follow(url("https://example.org/next?page=2")))
        );
        // The address is checked again before each request, so private ones are refused later;
        // these aren't web addresses at all.
        assert!(redirect_step(Rule::Clicked, &page, 302, Some("file:///etc/passwd")).is_err());
        assert!(redirect_step(Rule::Clicked, &page, 302, Some("javascript:alert(1)")).is_err());
        assert!(redirect_step(Rule::Clicked, &page, 302, Some("data:text/html,hi")).is_err());
    }

    #[test]
    fn pictures_come_from_the_sites_own_picture_hosts() {
        let site = |page: &str| automatic_site(&url(page));
        let allowed = |page: &str, picture: &str| picture_allowed(Rule::Automatic, site(page), &url(picture));

        assert!(allowed("https://youtu.be/dQw4w9WgXcQ", "https://i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg"));
        assert!(allowed("https://x.com/a/status/1", "https://pbs.twimg.com/media/ABC.jpg"));
        assert!(allowed(
            "https://www.facebook.com/veasna.im",
            "https://scontent-xpp1-1.xx.fbcdn.net/v/t1.0-9/1.jpg"
        ));
        assert!(allowed("https://www.instagram.com/p/C1/", "https://scontent.cdninstagram.com/v/t51.1.jpg"));
        assert!(allowed("https://www.tiktok.com/@a/video/1", "https://p16-sign-sg.tiktokcdn.com/obj/1.jpeg"));
        assert!(allowed(
            "https://en.wikipedia.org/wiki/Cambodia",
            "https://upload.wikimedia.org/wikipedia/commons/thumb/a/ab/Flag_of_Cambodia.svg/320px-Flag_of_Cambodia.svg.png"
        ));
        assert!(allowed(
            "https://en.wikipedia.org/wiki/Cambodia",
            "https://thumb.wikimedia.org/a/1280px-Flag.png"
        ));
        assert!(allowed("https://github.com/a/b", "https://opengraph.githubassets.com/1/a-b"));
        assert!(allowed("https://github.com/a/b", "https://repository-images.githubusercontent.com/1/a"));
        assert!(!allowed("https://github.com/a/b", "https://raw.githubusercontent.com/a/b/main/x.png"));

        assert!(allowed("https://im.khs.biz/download", "https://khs.biz/card.png"));
        assert!(allowed("https://inmean.org/", "https://www.inmean.org/card.png"));

        // The sender's own server, a look-alike, or not HTTPS: not loaded.
        assert!(!allowed("https://khs.biz/", "https://khs.biz.evil.org/card.png"));
        assert!(!allowed("https://inmean.org/", "https://evil.example/card.png"));
        assert!(!allowed("https://youtu.be/dQw4w9WgXcQ", "https://evil.example/pixel.jpg"));
        assert!(!allowed(
            "https://youtu.be/dQw4w9WgXcQ",
            "https://i.ytimg.com.evil.example/vi/a/hqdefault.jpg"
        ));
        assert!(!allowed("https://youtu.be/dQw4w9WgXcQ", "http://i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg"));
        assert!(!allowed("https://youtu.be/dQw4w9WgXcQ", "https://veasna-im.github.io/a.jpg"));
        assert!(!allowed("https://en.wikipedia.org/wiki/A", "https://evil.example/wikipedia.jpg"));
        // A site with no picture hosts of its own.
        assert!(!allowed("https://www.google.com/search?q=a", "https://lh3.googleusercontent.com/a"));
        // With nothing pressed there is no site to check against.
        assert!(!picture_allowed(Rule::Automatic, None, &url("https://i.ytimg.com/vi/a/hqdefault.jpg")));

        // Preview was pressed: the page's picture, from any secure web address.
        assert!(picture_allowed(Rule::Clicked, None, &url("https://img.example.org/a.png")));
        assert!(!picture_allowed(Rule::Clicked, None, &url("http://img.example.org/a.png")));
        assert!(!picture_allowed(Rule::Clicked, None, &url("data:image/svg+xml,hi")));
    }

    #[test]
    fn the_pages_picture_is_resolved_against_the_page() {
        let html = r#"
          <meta property="og:image" content="/static/cover.jpg">
          <meta property="og:type" content="video.other">
        "#;
        let (picture, video) = page_details(html, &url("https://example.org/posts/7?ref=chat"));
        assert_eq!(picture, Some(url("https://example.org/static/cover.jpg")));
        assert!(video);

        let html = r#"<meta name="twitter:image" content="https://cdn.example.org/a.jpg">"#;
        let (picture, video) = page_details(html, &url("https://example.org/posts/7"));
        assert_eq!(picture, Some(url("https://cdn.example.org/a.jpg")));
        assert!(!video);

        let (picture, video) = page_details("<title>No picture</title>", &url("https://example.org/"));
        assert_eq!(picture, None);
        assert!(!video);
    }

    #[test]
    fn youtubes_oembed_answer_becomes_the_card() {
        let answer = br#"{"version":"1.0","type":"video","provider_name":"YouTube","provider_url":"https://www.youtube.com/","title":"A walk by the river &amp; a sunset","author_name":"Someone in Phnom Penh","author_url":"https://www.youtube.com/@someone","thumbnail_url":"https://i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg","thumbnail_width":480,"thumbnail_height":360,"html":"<iframe src=\"https://www.youtube.com/embed/dQw4w9WgXcQ\"></iframe>","width":480,"height":270}"#;
        let (title, author, thumbnail) = parse_oembed(answer).expect("an oEmbed answer");
        assert_eq!(title, "A walk by the river & a sunset");
        assert_eq!(author, "Someone in Phnom Penh");
        assert_eq!(thumbnail, Some(url("https://i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg")));

        // Not a video: no title, so no card.
        assert!(parse_oembed(br#"{"error":"Invalid URL"}"#).is_err());
        assert!(parse_oembed(b"<html>Not found</html>").is_err());
        assert!(parse_oembed(b"").is_err());
    }

    #[test]
    fn the_oembed_question_names_the_video() {
        let video = url("https://youtu.be/dQw4w9WgXcQ?t=42");
        let mut ask = url("https://www.youtube.com/oembed");
        ask.query_pairs_mut().append_pair("url", video.as_str()).append_pair("format", "json");
        assert_eq!(ask.host_str(), Some("www.youtube.com"));
        let query: Vec<(String, String)> =
            ask.query_pairs().map(|(k, v)| (k.into_owned(), v.into_owned())).collect();
        assert_eq!(
            query,
            vec![("url".to_string(), video.to_string()), ("format".to_string(), "json".to_string())]
        );
    }

    #[test]
    fn thumbnails_are_small_jpegs() {
        use image::DynamicImage;
        use std::io::Cursor;

        // 1000 x 600 shrinks to 640 x 384: 16:9.
        let mut png = Vec::new();
        DynamicImage::new_rgb8(1000, 600)
            .write_to(&mut Cursor::new(&mut png), image::ImageFormat::Png)
            .expect("a PNG for the test");
        let data_url = thumbnail(&png).expect("a thumbnail");
        assert!(data_url.starts_with("data:image/jpeg;base64,"), "{data_url:.40}");
        let jpeg = BASE64.decode(&data_url["data:image/jpeg;base64,".len()..]).expect("base64");
        let thumb = image::ImageReader::new(Cursor::new(jpeg))
            .with_guessed_format()
            .expect("JPEG")
            .decode()
            .expect("decodes");
        assert_eq!((thumb.width(), thumb.height()), (640, 384));

        // A small picture stays as it is.
        let mut png = Vec::new();
        DynamicImage::new_rgb8(120, 80)
            .write_to(&mut Cursor::new(&mut png), image::ImageFormat::Png)
            .expect("a PNG for the test");
        let data_url = thumbnail(&png).expect("a thumbnail");
        let jpeg = BASE64.decode(&data_url["data:image/jpeg;base64,".len()..]).expect("base64");
        let thumb = image::ImageReader::new(Cursor::new(jpeg))
            .with_guessed_format()
            .expect("JPEG")
            .decode()
            .expect("decodes");
        assert_eq!((thumb.width(), thumb.height()), (120, 80));

        // Not a picture, or cut off half way.
        assert_eq!(thumbnail(b"<html>a page</html>"), None);
        assert_eq!(thumbnail(b""), None);
        assert_eq!(thumbnail(&png[..png.len() / 2]), None);
    }

    #[test]
    fn the_web_client_builds() {
        // Before this used the app's TLS, building it panicked and Preview never answered.
        client().expect("the web client builds");
    }

    /// Asks the real YouTube once, to see that its answers still have this shape. Left out of
    /// the normal run; start it with `cargo test --lib -- --ignored`.
    #[test]
    #[ignore = "asks the real YouTube and Wikipedia"]
    fn real_previews() {
        let runtime = tokio::runtime::Runtime::new().expect("a runtime for this test");
        let preview = runtime
            .block_on(fetch_preview("https://youtu.be/dQw4w9WgXcQ", true))
            .expect("no error")
            .expect("a card");
        assert_eq!(preview.site_name, "YouTube");
        assert!(preview.video);
        assert!(!preview.title.is_empty() && !preview.description.is_empty(), "{preview:?}");
        let picture = preview.image.as_deref().expect("a picture");
        assert!(picture.starts_with("data:image/jpeg;base64,"), "{picture:.40}");
        assert!(picture.len() < 400_000, "{} bytes", picture.len());
        println!(
            "title: {} | channel: {} | picture: {} bytes",
            preview.title,
            preview.description,
            picture.len()
        );

        // Fails when Wikipedia moves its pictures to a host the list lacks.
        let page = "https://en.wikipedia.org/wiki/Cambodia";
        let wiki = runtime.block_on(fetch_preview(page, true)).expect("no error").expect("a card");
        assert!(wiki.image.is_some(), "{wiki:?}");

        // A project with a picture of its own, which GitHub serves from another host.
        let page = "https://github.com/tauri-apps/tauri";
        let repo = runtime.block_on(fetch_preview(page, true)).expect("no error").expect("a card");
        assert!(repo.image.is_some(), "{repo:?}");

        // Not on the list: nothing is sent, so nothing comes back.
        assert_eq!(runtime.block_on(fetch_preview("https://example.org/", true)).expect("no error"), None);
    }

    #[test]
    fn head_end_is_found_in_any_case() {
        assert!(has_head_end(b"<meta x></HEAD><body>"));
        assert!(!has_head_end(b"<head><title>t</title></he"));
    }
}
